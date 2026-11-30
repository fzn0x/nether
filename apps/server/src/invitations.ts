// Invitations (ADR 0032): how anyone but the admin gets an account. A
// workspace's owner or admin invites someone as an admin or a member, and
// gets a secret token to send them, as a link the app makes; the server
// keeps only its SHA-256. Whoever has the token may accept it once, within
// seven days: signed in, into their account, or with a new account. An
// invitation for an email address may be accepted only by that address.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { type Database, type Queryable, readText, readTextOrNull, readTime } from "./db.ts";
import {
  emailField,
  emailKey,
  fail,
  limitByAddress,
  nameField,
  newPasswordField,
  tokenField,
  uuidField,
} from "./http.ts";
import { customRolesOff, higherRole, roleOf } from "./members.ts";
import { hashPassword } from "./passwords.ts";
import { proveAddress } from "./accounts.ts";
import { outsideDomains, withinDomains } from "./sharing.ts";
import {
  type Permissions,
  type Place,
  covers,
  customRoleOf,
  invitesMembers,
  placeOf,
  settingsOf,
} from "./places.ts";
import { type Level, accessible } from "./units.ts";
import {
  accountOf,
  csrfMissing,
  newToken,
  requestToken,
  sessionAccount,
  signedIn,
  startSession,
  tokenHash,
  useProvider,
} from "./sessions.ts";
import { type EventOrigin, type ServerEvents, accountActor, originOf } from "./events.ts";
import { SignInRefused, signInGuards } from "./signIns.ts";

/** Days an invitation can be accepted in. */
export const invitationDays = 7;

/** The roles an invitation may give: guests only with a page shared with them (ADR 0042). */
const invitedRoles = ["admin", "member", "guest"] as const;

interface Invite {
  readonly role: (typeof invitedRoles)[number];
  readonly email?: string;
  /** A shared page, to invite a guest to it alone, at `level`. */
  readonly unit?: string;
  readonly level?: Level;
  /** A custom role of the workspace whose base is `role` (ADR 0089). */
  readonly customRole?: string;
}

const inviteBody = {
  type: "object",
  required: ["role"],
  additionalProperties: false,
  properties: {
    role: { type: "string", enum: invitedRoles },
    email: emailField,
    unit: uuidField,
    level: { type: "string", enum: ["full", "edit", "comment", "view"] },
    customRole: uuidField,
  },
} as const;

interface WorkspaceParams {
  readonly workspace: string;
}

interface InvitationParams extends WorkspaceParams {
  readonly invitation: string;
}

const workspaceParams = {
  type: "object",
  required: ["workspace"],
  properties: { workspace: uuidField },
} as const;

const invitationParams = {
  type: "object",
  required: ["workspace", "invitation"],
  properties: { workspace: uuidField, invitation: uuidField },
} as const;

interface Lookup {
  readonly token: string;
}

const lookupBody = {
  type: "object",
  required: ["token"],
  additionalProperties: false,
  properties: { token: tokenField },
} as const;

interface Accept {
  readonly token: string;
  readonly name?: string;
  readonly email?: string;
  readonly password?: string;
}

const acceptBody = {
  type: "object",
  required: ["token"],
  additionalProperties: false,
  properties: {
    token: tokenField,
    name: nameField,
    email: emailField,
    password: newPasswordField,
  },
} as const;

const noInvitation = "That invitation does not exist, was accepted, or has expired.";
const otherAddress = "This invitation is for another email address.";

/** An invitation that can still be accepted. */
export interface OpenInvitation {
  readonly id: string;
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly role: string;
  /** The only address that may accept it, if it names one. */
  readonly email: string | null;
  /** The shared page it is to, and the level there, for a guest. */
  readonly unitId: string | null;
  readonly level: string | null;
  /** The custom role it gives, on `role` as its base (ADR 0089), if one. */
  readonly customRole: { readonly id: string; readonly name: string } | null;
}

/** The invitation a token's hash names, if it can still be accepted, locked until the transaction ends. */
export async function openInvitation(
  tx: Queryable,
  hash: string,
): Promise<OpenInvitation | undefined> {
  const { rows } = await tx.query(
    `SELECT i.id, i.workspace_id, i.role, i.email, i.unit_id, i.level, w.name AS workspace_name,
            r.id AS role_id, r.name AS role_name
       FROM invitations i JOIN workspaces w ON w.id = i.workspace_id
       LEFT JOIN custom_roles r ON r.workspace_id = i.workspace_id AND r.id = i.custom_role
      WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()
      FOR UPDATE OF i`,
    [hash],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    id: readText(row, "id"),
    workspaceId: readText(row, "workspace_id"),
    workspaceName: readText(row, "workspace_name"),
    role: readText(row, "role"),
    email: readTextOrNull(row, "email"),
    unitId: readTextOrNull(row, "unit_id"),
    level: readTextOrNull(row, "level"),
    customRole: customOf(row),
  };
}

/** An invitation's custom role from its row's `role_id` and `role_name`, or null. */
function customOf(row: Record<string, unknown>): { id: string; name: string } | null {
  const id = readTextOrNull(row, "role_id");
  return id === null ? null : { id, name: readText(row, "role_name") };
}

/**
 * Why an invitation is not accepted by an address while its workspace has
 * sharing domains (ADR 0089): the address is outside them, or the
 * invitation, made before them, names none; undefined when it may be.
 */
export async function outsideRefusal(
  db: Queryable,
  permissions: Permissions,
  invitation: OpenInvitation,
  email: string,
): Promise<string | undefined> {
  const domains = await permissions.domainsOf(db, invitation.workspaceId);
  if (domains === null) return undefined;
  if (invitation.email === null) {
    return `${outsideDomains(domains)} This invitation names no address: ask for a new one.`;
  }
  return withinDomains(email, domains) ? undefined : outsideDomains(domains);
}

/** Whether an invitation may be accepted by an address. */
export function invites(invitation: OpenInvitation, email: string): boolean {
  return invitation.email === null || emailKey(invitation.email) === emailKey(email);
}

/**
 * Accepts an invitation into an account, and gives the workspace with the
 * role the account has there: someone in it already keeps theirs. Someone
 * only a group placed there gets the invitation's role as their own, so
 * the group leaving does not take their place (ADR 0085), with its custom
 * role (ADR 0089).
 */
export async function acceptInvitation(
  tx: Queryable,
  invitation: OpenInvitation,
  userId: string,
  events: ServerEvents,
  origin: EventOrigin,
): Promise<{ id: string; name: string; role: string }> {
  const customRole = invitation.customRole?.id ?? null;
  // An invitation that named the address proves it (ADR 0089).
  if (invitation.email !== null) await proveAddress(tx, userId, invitation.email);
  await tx.query(
    `INSERT INTO memberships (workspace_id, user_id, role, custom_role) VALUES ($1, $2, $3, $4)
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    [invitation.workspaceId, userId, invitation.role, customRole],
  );
  const { rows: placed } = await tx.query(
    `SELECT role FROM memberships
      WHERE workspace_id = $1 AND user_id = $2 AND own_role = 'none'
      FOR UPDATE`,
    [invitation.workspaceId, userId],
  );
  if (placed[0] !== undefined) {
    const given = roleOf(readText(placed[0], "role"));
    const own = roleOf(invitation.role);
    const role = higherRole(own, given) ?? given;
    await tx.query(
      `UPDATE memberships SET role = $3, own_role = $4, custom_role = $5
        WHERE workspace_id = $1 AND user_id = $2`,
      [invitation.workspaceId, userId, role, role === own ? null : own, customRole],
    );
  }
  if (invitation.unitId !== null && invitation.level !== null) {
    await tx.query(
      `INSERT INTO unit_grants (unit_id, user_id, level) VALUES ($1, $2, $3)
       ON CONFLICT (unit_id, user_id) DO UPDATE SET level = excluded.level`,
      [invitation.unitId, userId, invitation.level],
    );
  }
  await tx.query("UPDATE invitations SET accepted_by = $1, accepted_at = now() WHERE id = $2", [
    userId,
    invitation.id,
  ]);
  const { rows } = await tx.query(
    "SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
    [invitation.workspaceId, userId],
  );
  const role = readText(rows[0], "role");
  const page =
    invitation.unitId === null ? {} : { unit: invitation.unitId, level: invitation.level };
  await events.emit(
    tx,
    {
      action: "invitation.accepted",
      actor: accountActor(userId),
      workspace: invitation.workspaceId,
      target: { type: "invitation", id: invitation.id },
      details: { role: invitation.role, ...page },
    },
    origin,
  );
  await events.emit(
    tx,
    {
      action: "member.joined",
      actor: accountActor(userId),
      workspace: invitation.workspaceId,
      target: { type: "account", id: userId },
      details: {
        role,
        ...page,
        ...(invitation.customRole === null ? {} : { customRole: invitation.customRole }),
      },
    },
    origin,
  );
  return { id: invitation.workspaceId, name: invitation.workspaceName, role };
}

export function registerInvitations(
  app: FastifyInstance,
  db: Database,
  events: ServerEvents,
  permissions: Permissions,
): void {
  const account = signedIn(db);
  const guards = signInGuards(db);

  /** An account's place in a workspace whose invitations it manages, or why it may not. */
  async function inviting(
    userId: string,
    workspaceId: string,
  ): Promise<Place | readonly [number, string]> {
    const place = await placeOf(db, permissions, userId, workspaceId);
    // A workspace the account is not in is not found, so its existence stays hidden.
    if (place === undefined) return [404, "This account is in no such workspace."];
    if (!invitesMembers(place.settings)) {
      return [403, "Your role in this workspace invites no one."];
    }
    return place;
  }

  /** Why an account may not manage a workspace's invitations, or undefined if it may. */
  async function refusal(
    userId: string,
    workspaceId: string,
  ): Promise<readonly [number, string] | undefined> {
    const found = await inviting(userId, workspaceId);
    return "settings" in found ? undefined : found;
  }

  app.post<{ Params: WorkspaceParams; Body: Invite }>(
    "/api/workspaces/:workspace/invitations",
    { schema: { params: workspaceParams, body: inviteBody }, preHandler: account },
    async (request, reply) => {
      const me = accountOf(request);
      const workspace = request.params.workspace.toLowerCase();
      const { role, level } = request.body;
      const unit = request.body.unit?.toLowerCase();
      let inviter: Place;
      if (unit === undefined) {
        if (role === "guest") {
          return fail(reply, 400, "A guest is invited to a page: name it, and their level there.");
        }
        const found = await inviting(me.id, workspace);
        if (!("settings" in found)) return fail(reply, ...found);
        inviter = found;
      } else {
        if (role !== "guest" || level === undefined) {
          return fail(reply, 400, "An invitation to a page makes a guest, at a level there.");
        }
        // Anyone with full access to a shared page, whose role invites guests, may invite someone to it.
        const { levels: found, units, place } = await accessible(db, permissions, me.id, workspace);
        if (place === undefined) return fail(reply, 404, "This account is in no such workspace.");
        if (units.get(unit)?.kind !== "page" || !found.has(unit)) {
          return fail(reply, 404, "This account has no such shared page here.");
        }
        if (found.get(unit) !== "full") {
          return fail(reply, 403, "Inviting someone to a page takes full access to it.");
        }
        if (!place.settings.guests) {
          return fail(reply, 403, "Your role in this workspace invites no guests.");
        }
        inviter = place;
      }
      // A custom role, on the invitation's role as its base (ADR 0089).
      const customRole = request.body.customRole?.toLowerCase() ?? null;
      const custom =
        customRole === null ? undefined : await customRoleOf(db, workspace, customRole);
      if (customRole !== null) {
        if (!(await permissions.on())) return fail(reply, 409, customRolesOff);
        if (custom === undefined)
          return fail(reply, 404, "This workspace has no such custom role.");
        if (custom.base !== role) {
          return fail(
            reply,
            400,
            `The role ${custom.name} is based on ${custom.base}: invite to it as ${custom.base}.`,
          );
        }
      }
      // No one invites to a role that may do more than their own, owners aside.
      if (
        inviter.role !== "owner" &&
        !covers(inviter.settings, custom?.settings ?? settingsOf(role))
      ) {
        return fail(reply, 403, "Your role invites to no role that may do more than your own.");
      }
      const token = newToken();
      const id = randomUUID();
      const email = request.body.email?.trim() ?? null;
      // While the workspace has domains, an invitation names an address at them (ADR 0089).
      const domains = await permissions.domainsOf(db, workspace);
      if (domains !== null && (email === null || !withinDomains(email, domains))) {
        await events.attempt(
          db,
          {
            action: "invitation.created",
            outcome: "failure",
            reason: "outside_domains",
            actor: accountActor(me.id),
            workspace,
            details: { role, email },
          },
          originOf(request),
          request.log,
        );
        return fail(
          reply,
          403,
          email === null
            ? `${outsideDomains(domains)} Name the address the invitation is for.`
            : outsideDomains(domains),
        );
      }
      const rows = await db.transaction(async (tx) => {
        const made = await tx.query(
          `INSERT INTO invitations
             (id, token_hash, workspace_id, role, email, invited_by, expires_at, unit_id, level,
              custom_role)
           VALUES ($1, $2, $3, $4, $5, $6, now() + $7 * interval '1 day', $8, $9, $10)
           RETURNING expires_at`,
          [
            id,
            tokenHash(token),
            workspace,
            role,
            email,
            me.id,
            invitationDays,
            unit ?? null,
            level ?? null,
            customRole,
          ],
        );
        await events.emit(
          tx,
          {
            action: "invitation.created",
            actor: accountActor(me.id),
            workspace,
            target: { type: "invitation", id, name: email },
            details: {
              role,
              ...(unit === undefined ? {} : { unit, level: level ?? null }),
              ...(custom === undefined ? {} : { customRole: { id: custom.id, name: custom.name } }),
            },
          },
          originOf(request),
        );
        return made.rows;
      });
      return reply.code(201).send({
        id,
        token,
        role,
        customRole: custom === undefined ? null : { id: custom.id, name: custom.name },
        email,
        ...(unit === undefined ? {} : { unit, level }),
        expiresAt: readTime(rows[0], "expires_at").toISOString(),
      });
    },
  );

  app.get<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/invitations",
    { schema: { params: workspaceParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const refused = await refusal(accountOf(request).id, workspace);
      if (refused !== undefined) return fail(reply, ...refused);
      const { rows } = await db.query(
        `SELECT i.id, i.role, i.email, i.created_at, i.expires_at, u.name AS invited_by,
                r.id AS role_id, r.name AS role_name
           FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
           LEFT JOIN custom_roles r ON r.workspace_id = i.workspace_id AND r.id = i.custom_role
          WHERE i.workspace_id = $1 AND i.accepted_at IS NULL AND i.expires_at > now()
          ORDER BY i.created_at`,
        [workspace],
      );
      return {
        invitations: rows.map((row) => ({
          id: readText(row, "id"),
          role: readText(row, "role"),
          customRole: customOf(row),
          email: readTextOrNull(row, "email"),
          invitedBy: readTextOrNull(row, "invited_by"),
          createdAt: readTime(row, "created_at").toISOString(),
          expiresAt: readTime(row, "expires_at").toISOString(),
        })),
      };
    },
  );

  app.delete<{ Params: InvitationParams }>(
    "/api/workspaces/:workspace/invitations/:invitation",
    { schema: { params: invitationParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request);
      const refused = await refusal(me.id, workspace);
      if (refused !== undefined) return fail(reply, ...refused);
      const revoked = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          `DELETE FROM invitations WHERE id = $1 AND workspace_id = $2 AND accepted_at IS NULL
           RETURNING id, role, email`,
          [request.params.invitation.toLowerCase(), workspace],
        );
        const row = rows[0];
        if (row === undefined) return false;
        await events.emit(
          tx,
          {
            action: "invitation.revoked",
            actor: accountActor(me.id),
            workspace,
            target: {
              type: "invitation",
              id: readText(row, "id"),
              name: readTextOrNull(row, "email"),
            },
            details: { role: readText(row, "role") },
          },
          originOf(request),
        );
        return true;
      });
      if (!revoked) return fail(reply, 404, noInvitation);
      return reply.code(204).send();
    },
  );

  // What an invitation is to, for the app to show before it is accepted.
  // The token travels in the body, not the address, which logs keep.
  app.post<{ Body: Lookup }>(
    "/api/invitations/lookup",
    {
      schema: { body: lookupBody },
      onRequest: limitByAddress(app, "invitation-lookup", 30, "5 minutes"),
    },
    async (request, reply) => {
      const { rows } = await db.query(
        `SELECT w.id AS workspace_id, w.name AS workspace_name, i.role, i.email, i.expires_at,
                i.unit_id, i.level, u.name AS invited_by, r.id AS role_id, r.name AS role_name
           FROM invitations i
           JOIN workspaces w ON w.id = i.workspace_id
           LEFT JOIN users u ON u.id = i.invited_by
           LEFT JOIN custom_roles r ON r.workspace_id = i.workspace_id AND r.id = i.custom_role
          WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
        [tokenHash(request.body.token)],
      );
      const row = rows[0];
      if (row === undefined) return fail(reply, 404, noInvitation);
      return {
        workspace: { id: readText(row, "workspace_id"), name: readText(row, "workspace_name") },
        role: readText(row, "role"),
        customRole: customOf(row),
        email: readTextOrNull(row, "email"),
        invitedBy: readTextOrNull(row, "invited_by"),
        // A page's title stays with those who open it: the app says "a page".
        ...(row.unit_id === null
          ? {}
          : { page: { unit: readText(row, "unit_id"), level: readText(row, "level") } }),
        expiresAt: readTime(row, "expires_at").toISOString(),
      };
    },
  );

  app.post<{ Body: Accept }>(
    "/api/invitations/accept",
    {
      schema: { body: acceptBody },
      onRequest: limitByAddress(app, "invitation-accept", 20, "15 minutes"),
    },
    async (request, reply) => {
      const { body } = request;
      // A request with a token accepts into its account; one whose token has
      // ended is refused, rather than making a second account.
      const session = requestToken(request);
      if (session === "csrf") return fail(reply, 403, csrfMissing);
      const me = session === undefined ? undefined : await sessionAccount(db, session.token);
      if (session !== undefined && me === undefined) {
        return fail(reply.header("www-authenticate", "Bearer"), 401, "Sign in again.");
      }
      if (
        me === undefined &&
        (body.name === undefined || body.email === undefined || body.password === undefined)
      ) {
        return fail(reply, 400, "Give a name, an email address and a password for the account.");
      }
      // An address whose domain signs in through a provider joins through it.
      const required =
        me === undefined && body.email !== undefined
          ? await guards.requiredFor(body.email)
          : undefined;
      // Hashed before the transaction, which a slow hash would hold.
      const passwordHash =
        me === undefined && body.password !== undefined
          ? await hashPassword(body.password)
          : undefined;

      const outcome = await db
        .transaction(async (tx) => {
          const invitation = await openInvitation(tx, tokenHash(body.token));
          if (invitation === undefined) return { status: 404, message: noInvitation } as const;
          const email = me?.email ?? body.email ?? "";
          if (!invites(invitation, email)) return { status: 403, message: otherAddress } as const;
          const outside = await outsideRefusal(tx, permissions, invitation, email);
          if (outside !== undefined) {
            return { status: 403, message: outside, outside: invitation.workspaceId } as const;
          }

          let user = me && {
            id: me.id,
            name: me.name,
            email: me.email,
            instanceAdmin: me.instanceAdmin,
          };
          if (user === undefined) {
            const taken = await tx.query("SELECT 1 FROM users WHERE email_key = $1", [
              emailKey(email),
            ]);
            if (taken.rows.length > 0) {
              return {
                status: 409,
                message: "An account has this email address already: sign in, then accept.",
              } as const;
            }
            user = {
              id: randomUUID(),
              name: (body.name ?? "").trim(),
              email: email.trim(),
              instanceAdmin: false,
            };
            await tx.query(
              "INSERT INTO users (id, email, email_key, name, password_hash) VALUES ($1, $2, $3, $4, $5)",
              [user.id, user.email, emailKey(email), user.name, passwordHash],
            );
            await events.emit(
              tx,
              {
                action: "account.created",
                actor: accountActor(user.id),
                target: { type: "account", id: user.id, name: user.name },
                details: { by: "invitation" },
              },
              originOf(request),
            );
          }

          const workspace = await acceptInvitation(
            tx,
            invitation,
            user.id,
            events,
            originOf(request),
          );
          const session =
            me === undefined
              ? await startSession(tx, user.id, request, { method: "invitation", events, guards })
              : undefined;
          return {
            status: me === undefined ? 201 : 200,
            body: { ...session, user, workspace },
          } as const;
        })
        .catch(async (error: unknown) => {
          // Refused, the account it made is not kept; the attempt is told of.
          if (!(error instanceof SignInRefused)) throw error;
          await events.attempt(
            db,
            {
              action: "session.signed_in",
              outcome: "failure",
              reason: error.refusal.reason,
              actor: { kind: "anonymous", email: (body.email ?? "").slice(0, 320) },
              details: { method: "invitation" },
            },
            originOf(request),
            request.log,
          );
          return "refused" as const;
        });
      if (outcome === "refused") {
        return required === undefined
          ? fail(reply, 403, "This server signs people in through a provider: join with it.")
          : useProvider(reply, body.email ?? "", required);
      }
      if ("outside" in outcome) {
        await events.attempt(
          db,
          {
            action: "invitation.accepted",
            outcome: "failure",
            reason: "outside_domains",
            actor:
              me === undefined
                ? { kind: "anonymous", email: (body.email ?? "").slice(0, 320) }
                : accountActor(me.id),
            workspace: outcome.outside,
          },
          originOf(request),
          request.log,
        );
      }
      if ("message" in outcome) return fail(reply, outcome.status, outcome.message);
      return reply.code(outcome.status).send(outcome.body);
    },
  );
}
