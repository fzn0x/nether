// Share links (ADR 0071). A link opens one page shared on its own, with its
// subpages, to anyone with it, at a level, through the web app at
// /s#<token>. Those with full access to the page make, list and revoke its
// links. Opening one starts a visit: its token in an HttpOnly cookie, kept
// as its hash, which the sync server takes for that page's unit alone, and
// the attachments route for its workspace's files, by their hash. A data
// policy (ADR 0088) may let a workspace's links only view, or open nothing.
// While a workspace shares within its domains (ADR 0089), its new links are
// for them: one opens only for someone signed in with a proved address at
// them, whose visit is theirs; and its links for anyone are paused. Once no
// domains hold, a link for them still opens only for a signed-in account,
// any on the server, never anonymously.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readCookies } from "./cookies.ts";
import { type DataPolicy, linksOff, linksViewOnly } from "./dataPolicies.ts";
import { type Database, type Queryable, readText, readTextOrNull, readTime } from "./db.ts";
import { fail, limitByAddress, passwordField, tokenField, uuidField } from "./http.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import {
  accountOf,
  newToken,
  requestToken,
  sessionAccount,
  signedIn,
  tokenHash,
} from "./sessions.ts";
import { outsideDomains, withinDomains } from "./sharing.ts";
import { accessible, vaultDocument } from "./units.ts";
import { membership } from "./workspaces.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";
import type { Permissions } from "./places.ts";

export const linkPrefix = "nether_link_";
export const visitPrefix = "nether_visit_";
export const visitCookie = "nether_visit";

/** The levels a link opens its page at: to read, to comment, or to edit. */
const linkLevels = ["view", "comment", "edit"] as const;
export type LinkLevel = "view" | "comment" | "edit";

/** The most links a page has at once. */
export const maxLinks = 20;
/** The longest a visit lasts, in days, when its link lasts longer. */
const visitDays = 30;

/** Whom a link opens for: anyone with it, or someone at its workspace's domains (ADR 0089). */
export type LinkAudience = "anyone" | "domains";

/** What a visit opens: a page's unit in a workspace, at its link's level. */
export interface Visit {
  readonly link: string;
  /** The account whose visit it is, for a link for the domains; none for anyone's. */
  readonly account: string | null;
  readonly workspace: string;
  readonly unit: string;
  readonly level: LinkLevel;
  /** The note the shared page is. */
  readonly page: string;
}

/** A link as those who manage its page see it. */
export interface LinkInfo {
  readonly id: string;
  readonly url: string;
  readonly level: LinkLevel;
  readonly password: boolean;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly createdBy: string | null;
  readonly audience: LinkAudience;
  /** A link for anyone while its workspace shares within its domains: kept, opening nothing. */
  readonly paused: boolean;
}

function isLinkLevel(value: unknown): value is LinkLevel {
  return value === "view" || value === "comment" || value === "edit";
}

/** What links read of a workspace's data policy. */
export interface LinkPolicies {
  of(workspace: string): Promise<DataPolicy>;
}

/** A link's level as its workspace's policy lets it open: only to view, or not at all. */
export function levelAllowed(level: LinkLevel, policy: DataPolicy): LinkLevel | undefined {
  if (policy.shareLinks === "off") return undefined;
  return policy.shareLinks === "view" ? "view" : level;
}

/**
 * The visit a cookie's token gives, while its link lasts, its workspace's
 * policy lets it open, and its workspace's domains let it (ADR 0089): a
 * link for anyone opens nothing while it has domains, and a visit of a link
 * for them is its account's, while it is active with a proved address at them.
 */
export async function visitOf(
  db: Queryable,
  policies: LinkPolicies,
  permissions: Permissions,
  token: string | undefined,
): Promise<Visit | undefined> {
  const visit = await storedVisit(db, token);
  if (visit === undefined) return undefined;
  const level = levelAllowed(visit.level, await policies.of(visit.workspace));
  if (level === undefined) return undefined;
  if (!(await visitHolds(db, permissions, visit))) return undefined;
  return { ...visit, level };
}

/** Whether a stored visit opens while its workspace's domains hold. */
async function visitHolds(db: Queryable, permissions: Permissions, visit: StoredVisit) {
  const domains = await permissions.domainsOf(db, visit.workspace);
  // A link for anyone opens while no domains hold.
  if (visit.audience === "anyone") return domains === null;
  // A link for the domains stays a signed-in account's, whether or not they still hold.
  if (visit.account === null) return false;
  const { rows } = await db.query(
    "SELECT email, email_proved_at IS NOT NULL AS proved FROM users WHERE id = $1 AND deactivated_at IS NULL",
    [visit.account],
  );
  const row = rows[0];
  if (row === undefined) return false;
  return (
    domains === null || (row.proved === true && withinDomains(readText(row, "email"), domains))
  );
}

/** A visit as stored, with whom its link opens for. */
interface StoredVisit extends Visit {
  readonly audience: LinkAudience;
}

/** The visit a cookie's token gives, while its link lasts, at the level the link was made with. */
async function storedVisit(
  db: Queryable,
  token: string | undefined,
): Promise<StoredVisit | undefined> {
  if (token?.startsWith(visitPrefix) !== true) return undefined;
  const { rows } = await db.query(
    `SELECT l.id, l.workspace_id, l.unit_id, l.level, l.audience, v.user_id, u.root_note
       FROM link_visits v
       JOIN share_links l ON l.id = v.link_id
       JOIN units u ON u.id = l.unit_id
       JOIN workspaces w ON w.id = l.workspace_id
      WHERE v.token_hash = $1 AND v.expires_at > now()
        AND (l.expires_at IS NULL OR l.expires_at > now())
        AND w.encryption = 'none'`,
    [tokenHash(token)],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  const level = row.level;
  const page = readTextOrNull(row, "root_note");
  if (!isLinkLevel(level) || page === null) return undefined;
  return {
    link: readText(row, "id"),
    account: readTextOrNull(row, "user_id"),
    workspace: readText(row, "workspace_id"),
    unit: readText(row, "unit_id"),
    level,
    page,
    audience: row.audience === "domains" ? "domains" : "anyone",
  };
}

/** A request's visit token, from its cookie. */
export function visitToken(cookieHeader: string | null | undefined): string | undefined {
  const token = readCookies(cookieHeader).get(visitCookie);
  return token === undefined || token === "" ? undefined : token;
}

/** Whether a request comes from a page of this server, as a WebSocket's Origin says. */
function sameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (origin === null || host === null) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The visit a WebSocket's cookie gives: only from this server's own pages, as a session's. */
export function socketVisitToken(headers: Headers): string | undefined {
  return sameOrigin(headers) ? visitToken(headers.get("cookie")) : undefined;
}

/** A link's address, at the web app's page that opens it. */
function linkUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/s#${token}`;
}

/** The server's address as people reach it: the configured one, or what the request was sent to. */
function baseOf(request: FastifyRequest, publicUrl: string | null): string {
  return publicUrl ?? `${request.protocol}://${request.host}`;
}

const workspaceUnitParams = {
  type: "object",
  required: ["workspace", "unit"],
  properties: { workspace: uuidField, unit: uuidField },
} as const;

const linkParams = {
  type: "object",
  required: ["workspace", "unit", "link"],
  properties: { workspace: uuidField, unit: uuidField, link: uuidField },
} as const;

interface NewLink {
  readonly level: LinkLevel;
  readonly expiresAt?: string;
  readonly password?: string;
}

const newLinkBody = {
  type: "object",
  required: ["level"],
  additionalProperties: false,
  properties: {
    level: { type: "string", enum: linkLevels },
    expiresAt: { type: "string", format: "date-time" },
    password: passwordField,
  },
} as const;

const openBody = {
  type: "object",
  required: ["token"],
  additionalProperties: false,
  properties: { token: tokenField, password: passwordField },
} as const;

export const noPage = "This link opens nothing: it was revoked, or it expired.";
/** Why a link for anyone opens nothing while its workspace shares within domains (ADR 0089). */
export const linkPaused =
  "This link is paused: its workspace now shares only within its domains. Ask for a new link.";

/** Why a link for a workspace's domains asks to sign in, once no domains hold: it never opens for anyone. */
export const signInToOpen = "Sign in to open this link.";

/** Why a link for a workspace's domains asks its visitor to sign in first. */
export function signInFor(domains: readonly string[]): string {
  return `Sign in with your address at ${domains.join(", ")} to open this link.`;
}

/** Why a link for a workspace's domains takes an address the server saw proved. */
export function proveFor(domains: readonly string[]): string {
  return `This link opens for addresses at ${domains.join(", ")} that this server has seen proved: sign in with a code sent to yours, then open it again.`;
}

/** Why a link refused for its workspace's domains, which its page tells in its own words (ADR 0089). */
type DomainsRefusal = "paused" | "sign_in_needed" | "outside_domains" | "address_not_proved";

/**
 * Refuses a link for its workspace's domains, saying why by its reason and
 * the domains that hold, so the web app's page tells it in the visitor's
 * language, and offers to sign in when that is what it takes.
 */
function refuseForDomains(
  reply: FastifyReply,
  statusCode: 401 | 403,
  message: string,
  reason: DomainsRefusal,
  domains: readonly string[] | null,
): FastifyReply {
  return reply.code(statusCode).send({
    statusCode,
    error: statusCode === 401 ? "Unauthorized" : "Forbidden",
    message,
    reason,
    domains,
    ...(reason === "sign_in_needed" ? { signIn: true } : {}),
  });
}

export const needsPassword = "This link takes a password.";
export const wrongLinkPassword = "That password is not this link's.";

/** Sets a visit's cookie, which only the server reads, until it ends. */
function setVisitCookie(
  reply: FastifyReply,
  request: FastifyRequest,
  token: string,
  expiresAt: Date,
) {
  const secure =
    request.protocol === "https" || ["localhost", "127.0.0.1", "[::1]"].includes(request.hostname);
  reply.header(
    "set-cookie",
    [
      `${visitCookie}=${encodeURIComponent(token)}`,
      "Path=/",
      "SameSite=Strict",
      "HttpOnly",
      `Expires=${expiresAt.toUTCString()}`,
      ...(secure ? ["Secure"] : []),
    ].join("; "),
  );
}

/**
 * The routes of share links: listing, making and revoking a page's, with
 * full access to it, and opening one, which anyone with it may.
 * `disconnect` closes a link's visits' connections when it is revoked.
 */
export function registerLinks(
  app: FastifyInstance,
  db: Database,
  options: {
    readonly publicUrl: string | null;
    readonly webApp: boolean;
    readonly disconnect: (userId: string) => void;
    readonly events: ServerEvents;
    readonly policies: LinkPolicies & {
      listen(listener: (workspaces: readonly string[] | null) => void): void;
    };
    /** Whether advanced permissions hold (ADR 0089). */
    readonly permissions: Permissions;
  },
): void {
  const { events, permissions } = options;
  const account = signedIn(db);
  const { policies } = options;

  // A policy that changes closes the visits of the workspaces it holds for,
  // so each connects again at the level the policy now allows, or not at all.
  policies.listen((workspaces) => {
    db.query(
      "SELECT id FROM share_links WHERE $1::uuid[] IS NULL OR workspace_id = ANY($1::uuid[])",
      [workspaces],
    ).then(
      ({ rows }) => {
        for (const row of rows) options.disconnect(visitor(readText(row, "id")));
      },
      (error: unknown) => {
        app.log.error({ err: error }, "Could not close the visits a data policy changed");
      },
    );
  });

  /** The page's unit, when the account has full access to it; else why not. */
  async function managed(request: FastifyRequest<{ Params: { workspace: string; unit: string } }>) {
    const workspace = request.params.workspace.toLowerCase();
    const unit = request.params.unit.toLowerCase();
    const me = accountOf(request).id;
    const place = await membership(db, me, workspace);
    if (place === undefined) return [404, "This account is in no such workspace."] as const;
    if (place.encryption !== "none") {
      return [409, "An encrypted workspace has no share links yet."] as const;
    }
    const { levels, units, place: placed } = await accessible(db, permissions, me, workspace);
    if (units.get(unit)?.kind !== "page")
      return [404, "This workspace shares no such page."] as const;
    if (levels.get(unit) !== "full") {
      return [403, "Managing a page's links takes full access to it."] as const;
    }
    // Whether its role makes links (ADR 0089); listing and revoking them take full access alone.
    return { workspace, unit, makes: placed?.settings.shareLinks === true };
  }

  const listed = (
    request: FastifyRequest,
    rows: readonly Record<string, unknown>[],
    domains: readonly string[] | null,
  ): LinkInfo[] =>
    rows.map((row) => {
      const level = row.level;
      const expires = row.expires_at;
      const audience: LinkAudience = row.audience === "domains" ? "domains" : "anyone";
      return {
        id: readText(row, "id"),
        url: linkUrl(baseOf(request, options.publicUrl), readText(row, "token")),
        level: isLinkLevel(level) ? level : "view",
        password: row.password_hash !== null,
        expiresAt: expires === null ? null : readTime(row, "expires_at").toISOString(),
        createdAt: readTime(row, "created_at").toISOString(),
        createdBy: readTextOrNull(row, "created_by_name"),
        audience,
        paused: audience === "anyone" && domains !== null,
      };
    });

  const linkColumns = `l.id, l.token, l.level, l.password_hash, l.expires_at, l.created_at,
    l.audience, u.name AS created_by_name`;

  app.get<{ Params: { workspace: string; unit: string } }>(
    "/api/workspaces/:workspace/units/:unit/links",
    { schema: { params: workspaceUnitParams }, preHandler: account },
    async (request, reply) => {
      const found = await managed(request);
      if (!("unit" in found)) return fail(reply, found[0], found[1]);
      const { rows } = await db.query(
        `SELECT ${linkColumns} FROM share_links l LEFT JOIN users u ON u.id = l.created_by
          WHERE l.unit_id = $1 ORDER BY l.created_at, l.id`,
        [found.unit],
      );
      // What the workspace's data policy lets its links do, and its domains, for the page to say.
      const domains = await permissions.domainsOf(db, found.workspace);
      return {
        links: listed(request, rows, domains),
        policy: (await policies.of(found.workspace)).shareLinks,
        domains,
      };
    },
  );

  app.post<{ Params: { workspace: string; unit: string }; Body: NewLink }>(
    "/api/workspaces/:workspace/units/:unit/links",
    { schema: { params: workspaceUnitParams, body: newLinkBody }, preHandler: account },
    async (request, reply) => {
      if (!options.webApp) {
        return fail(reply, 409, "This server serves no web app, which is what opens a link.");
      }
      const found = await managed(request);
      if (!("unit" in found)) return fail(reply, found[0], found[1]);
      if (!found.makes)
        return fail(reply, 403, "Your role in this workspace makes no share links.");
      const allowed = levelAllowed(request.body.level, await policies.of(found.workspace));
      if (allowed === undefined) return fail(reply, 403, linksOff);
      if (allowed !== request.body.level) return fail(reply, 403, linksViewOnly);
      const expires =
        request.body.expiresAt === undefined ? null : new Date(request.body.expiresAt);
      if (expires !== null && expires.getTime() <= Date.now()) {
        return fail(reply, 400, "A link's expiry is in the future.");
      }
      const password =
        request.body.password === undefined ? null : await hashPassword(request.body.password);
      // While the workspace has domains, every new link is for them (ADR 0089).
      const domains = await permissions.domainsOf(db, found.workspace);
      const audience: LinkAudience = domains === null ? "anyone" : "domains";
      const id = randomUUID();
      const token = `${linkPrefix}${newToken()}`;
      const made = await db.transaction(async (tx) => {
        // Counted under a lock on the page's unit, so two at once cannot pass the most.
        await tx.query("SELECT id FROM units WHERE id = $1 FOR UPDATE", [found.unit]);
        const { rows: counted } = await tx.query(
          "SELECT count(*)::integer AS count FROM share_links WHERE unit_id = $1",
          [found.unit],
        );
        if (Number(counted[0]?.count ?? 0) >= maxLinks) return false;
        await tx.query(
          `INSERT INTO share_links
             (id, workspace_id, unit_id, token, level, password_hash, expires_at, created_by, audience)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            found.workspace,
            found.unit,
            token,
            request.body.level,
            password,
            expires,
            accountOf(request).id,
            audience,
          ],
        );
        await events.emit(
          tx,
          {
            action: "share_link.created",
            actor: accountActor(accountOf(request).id),
            workspace: found.workspace,
            target: { type: "share_link", id },
            details: {
              unit: found.unit,
              level: request.body.level,
              password: password !== null,
              expiresAt: expires === null ? null : expires.toISOString(),
              audience,
            },
          },
          originOf(request),
        );
        return true;
      });
      if (!made) {
        return fail(reply, 409, `A page has at most ${String(maxLinks)} links: revoke one first.`);
      }
      const { rows } = await db.query(
        `SELECT ${linkColumns} FROM share_links l LEFT JOIN users u ON u.id = l.created_by
          WHERE l.id = $1`,
        [id],
      );
      return reply.code(201).send(listed(request, rows, domains)[0]);
    },
  );

  // Revoking ends the link's visits, and closes what they had open.
  app.delete<{ Params: { workspace: string; unit: string; link: string } }>(
    "/api/workspaces/:workspace/units/:unit/links/:link",
    { schema: { params: linkParams }, preHandler: account },
    async (request, reply) => {
      const found = await managed(request);
      if (!("unit" in found)) return fail(reply, found[0], found[1]);
      const link = request.params.link.toLowerCase();
      const rows = await db.transaction(async (tx) => {
        const revoked = await tx.query(
          "DELETE FROM share_links WHERE id = $1 AND unit_id = $2 RETURNING id, level",
          [link, found.unit],
        );
        const row = revoked.rows[0];
        if (row !== undefined) {
          await events.emit(
            tx,
            {
              action: "share_link.revoked",
              actor: accountActor(accountOf(request).id),
              workspace: found.workspace,
              target: { type: "share_link", id: link },
              details: { unit: found.unit, level: readText(row, "level") },
            },
            originOf(request),
          );
        }
        return revoked.rows;
      });
      if (rows.length === 0) return fail(reply, 404, "This page has no such link.");
      options.disconnect(visitor(link));
      return reply.code(204).send();
    },
  );

  // Opening a link, which anyone with it may: guessing is held back by address.
  app.post<{ Body: { readonly token: string; readonly password?: string } }>(
    "/api/links/open",
    {
      schema: { body: openBody },
      onRequest: limitByAddress(app, "link-open", 30, "15 minutes"),
    },
    async (request, reply) => {
      const { token, password } = request.body;
      /** A link that would not open, told as a visit refused, an account's when one asked. */
      const refused = async (
        reason: string,
        link?: string,
        workspace?: string,
        asking?: string,
      ) => {
        await events.attempt(
          db,
          {
            action: "share_link.opened",
            outcome: "failure",
            reason,
            actor:
              asking !== undefined
                ? accountActor(asking)
                : link === undefined
                  ? { kind: "anonymous" }
                  : { kind: "visitor", link, name: null },
            ...(workspace === undefined ? {} : { workspace }),
            ...(link === undefined ? {} : { target: { type: "share_link", id: link } }),
          },
          originOf(request),
          request.log,
        );
      };
      if (!token.startsWith(linkPrefix)) {
        await refused("no such link");
        return fail(reply, 404, noPage);
      }
      const { rows } = await db.query(
        `SELECT l.id, l.workspace_id, l.unit_id, l.level, l.password_hash, l.expires_at,
                l.audience, u.root_note
           FROM share_links l
           JOIN units u ON u.id = l.unit_id
           JOIN workspaces w ON w.id = l.workspace_id
          WHERE l.token = $1 AND (l.expires_at IS NULL OR l.expires_at > now())
            AND w.encryption = 'none'`,
        [token],
      );
      const row = rows[0];
      const page = row === undefined ? null : readTextOrNull(row, "root_note");
      if (row === undefined || page === null) {
        await refused("no such link, or it expired");
        return fail(reply, 404, noPage);
      }
      const workspace = readText(row, "workspace_id");
      const level = levelAllowed(
        isLinkLevel(row.level) ? row.level : "view",
        await policies.of(workspace),
      );
      // Told before its password is asked, as it opens nothing whatever it is.
      if (level === undefined) {
        await refused("the server's data policy allows no links", readText(row, "id"), workspace);
        return fail(reply, 403, linksOff);
      }
      // While its workspace has domains, a link for anyone is paused, and one
      // for them opens only for an account signed in with a proved address
      // at them, whose visit it is (ADR 0089). With none holding, a link for
      // the domains still opens only for a signed-in account, never for anyone.
      const domains = await permissions.domainsOf(db, workspace);
      let visitorAccount: string | null = null;
      const id = readText(row, "id");
      if (row.audience !== "domains" && domains !== null) {
        await refused("paused", id, workspace);
        return refuseForDomains(reply, 403, linkPaused, "paused", domains);
      }
      if (row.audience === "domains") {
        const session = requestToken(request);
        const signed =
          session === undefined || session === "csrf"
            ? undefined
            : await sessionAccount(db, session.token);
        if (signed === undefined) {
          await refused("sign_in_needed", id, workspace);
          // Said so the web app's link page offers to sign in, then comes back (ADR 0089).
          return refuseForDomains(
            reply,
            401,
            domains === null ? signInToOpen : signInFor(domains),
            "sign_in_needed",
            domains,
          );
        }
        if (domains !== null) {
          const { rows: proved } = await db.query(
            "SELECT email_proved_at IS NOT NULL AS proved FROM users WHERE id = $1",
            [signed.id],
          );
          if (!withinDomains(signed.email, domains)) {
            await refused("outside_domains", id, workspace, signed.id);
            return refuseForDomains(
              reply,
              403,
              outsideDomains(domains),
              "outside_domains",
              domains,
            );
          }
          if (proved[0]?.proved !== true) {
            await refused("address_not_proved", id, workspace, signed.id);
            return refuseForDomains(reply, 403, proveFor(domains), "address_not_proved", domains);
          }
        }
        visitorAccount = signed.id;
      }
      const hash = readTextOrNull(row, "password_hash");
      if (hash !== null) {
        // Asked for the password first: not a refusal yet.
        if (password === undefined) return fail(reply, 401, needsPassword);
        if (!(await verifyPassword(password, hash))) {
          await refused("wrong password", readText(row, "id"), readText(row, "workspace_id"));
          return fail(reply, 401, wrongLinkPassword);
        }
      }
      const link = readText(row, "id");
      const linkExpires = row.expires_at === null ? undefined : readTime(row, "expires_at");
      const longest = Date.now() + visitDays * 86_400_000;
      const ends = new Date(Math.min(linkExpires?.getTime() ?? longest, longest));
      const visit = `${visitPrefix}${newToken()}`;
      await db.transaction(async (tx) => {
        await tx.query(
          "INSERT INTO link_visits (token_hash, link_id, expires_at, user_id) VALUES ($1, $2, $3, $4)",
          [tokenHash(visit), link, ends, visitorAccount],
        );
        await events.emit(
          tx,
          {
            action: "share_link.opened",
            // A visit of a link for the domains is its account's.
            actor:
              visitorAccount === null
                ? { kind: "visitor", link, name: null }
                : accountActor(visitorAccount),
            workspace: readText(row, "workspace_id"),
            target: { type: "share_link", id: link },
            details: {
              unit: readText(row, "unit_id"),
              level: isLinkLevel(row.level) ? row.level : "view",
              ...(visitorAccount === null ? {} : { link }),
            },
          },
          originOf(request),
        );
      });
      setVisitCookie(reply, request, visit, ends);
      const unit = readText(row, "unit_id");
      return {
        workspace,
        unit,
        document: vaultDocument(unit),
        level,
        page,
        expiresAt: ends.toISOString(),
        // Whose visit it is, for a link for the domains: their comments and caret carry their name.
        visitor: await visitorOf(db, visitorAccount),
      };
    },
  );

  // What the visit a page's cookie carries opens, for the page to show again on reload.
  app.get("/api/links/visit", async (request, reply) => {
    const visit = await storedVisit(db, visitToken(request.headers.cookie));
    if (visit === undefined) return fail(reply, 401, noPage);
    const level = levelAllowed(visit.level, await policies.of(visit.workspace));
    if (level === undefined) return fail(reply, 403, linksOff);
    if (!(await visitHolds(db, permissions, visit))) {
      return fail(reply, 403, visit.audience === "anyone" ? linkPaused : noPage);
    }
    return {
      workspace: visit.workspace,
      unit: visit.unit,
      document: vaultDocument(visit.unit),
      level,
      page: visit.page,
      visitor: await visitorOf(db, visit.account),
    };
  });
}

/** The account a visit is, as its page names it; none for a visit of a link for anyone. */
async function visitorOf(
  db: Queryable,
  account: string | null,
): Promise<{ readonly id: string; readonly name: string } | null> {
  if (account === null) return null;
  const { rows } = await db.query("SELECT name FROM users WHERE id = $1", [account]);
  return rows[0] === undefined ? null : { id: account, name: readText(rows[0], "name") };
}

/** The user ID a visit's connections carry, for its link's revoking to close them. */
export function visitor(link: string): string {
  return `visit:${link}`;
}
