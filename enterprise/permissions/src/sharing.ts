// Sharing within a workspace's domains (ADR 0089): its owners' routes, to
// set its domains and to remove those outside them, and the console's, for
// an instance admin to set them for every workspace or for one set apart,
// which holds over its owners'. Core holds the rules wherever access is
// given; these routes change the domains, then settle what groups give
// again and close every connection and visit of the workspaces they touch,
// so each comes back under the domains now.
import type { Queryable } from "@nether/server/src/db.ts";
import { readText, readTextOrNull } from "@nether/server/src/db.ts";
import type { EnterpriseContext } from "@nether/server/src/enterprise.ts";
import {
  type EventActor,
  type EventOrigin,
  type ServerEvents,
  accountActor,
  originOf,
} from "@nether/server/src/events.ts";
import { instanceAdmin } from "@nether/server/src/features.ts";
import { uuidField } from "@nether/server/src/http.ts";
import { visitor } from "@nether/server/src/links.ts";
import { deleteMembership, settleMemberships } from "@nether/server/src/members.ts";
import { type Permissions, placeOf } from "@nether/server/src/places.ts";
import { accountOf, signedIn } from "@nether/server/src/sessions.ts";
import {
  everyDomains,
  everyDomainsKey,
  mostDomains,
  readDomains,
  serverDomains,
  sharingOf,
  withinDomains,
} from "@nether/server/src/sharing.ts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { Refused, refusing } from "./refusals.ts";

const domainsBody = {
  type: "object",
  required: ["domains"],
  additionalProperties: false,
  properties: {
    domains: {
      type: "array",
      maxItems: mostDomains * 2,
      items: { type: "string", maxLength: 253 },
    },
  },
} as const;

const workspaceParams = {
  type: "object",
  required: ["workspace"],
  properties: { workspace: uuidField },
} as const;

interface WorkspaceParams {
  readonly workspace: string;
}

const noWorkspace = "This account is in no such workspace.";
const ownersOnly = "Only the workspace's owners set its sharing domains.";

/** The most workspaces the console lists to set apart. */
const mostListed = 1000;

/** Domains a request gives, as kept; or the refusal it answers. */
function given(domains: readonly string[]): string[] {
  const read = readDomains(domains);
  if ("refused" in read) throw new Refused(400, read.refused);
  return read;
}

/** Who changes domains, as the events and the places settled name them. */
interface Changer {
  readonly actor: EventActor;
  readonly origin: EventOrigin;
  readonly events: ServerEvents;
  readonly permissions: Permissions;
}

/**
 * After domains changed, in the caller's transaction: what groups give is
 * settled again in each workspace, as their members may now be in or out;
 * gives everyone whose connections and visits close once it commits: every
 * member of the workspaces, and every visit of their links.
 */
async function settleWorkspaces(
  tx: Queryable,
  changer: Changer,
  workspaces: readonly string[],
): Promise<Set<string>> {
  if (workspaces.length === 0) return new Set();
  const { rows: placed } = await tx.query(
    `SELECT DISTINCT gw.workspace_id, gm.user_id FROM group_workspaces gw
       JOIN group_members gm ON gm.group_id = gw.group_id
      WHERE gw.workspace_id = ANY($1::uuid[])`,
    [workspaces],
  );
  await settleMemberships(
    tx,
    placed.map((row) => ({
      workspace: readText(row, "workspace_id"),
      user: readText(row, "user_id"),
    })),
    { actor: changer.actor, origin: changer.origin, permissions: changer.permissions },
    changer.events,
  );
  const closing = new Set<string>();
  const { rows: members } = await tx.query(
    "SELECT user_id FROM memberships WHERE workspace_id = ANY($1::uuid[])",
    [workspaces],
  );
  for (const row of members) closing.add(readText(row, "user_id"));
  const { rows: links } = await tx.query(
    "SELECT id FROM share_links WHERE workspace_id = ANY($1::uuid[])",
    [workspaces],
  );
  for (const row of links) closing.add(visitor(readText(row, "id")));
  return closing;
}

/** The workspace's members whose address is outside the domains, as owners see them. */
async function outside(db: Queryable, workspace: string, domains: readonly string[] | null) {
  if (domains === null) return [];
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, m.role, m.own_role FROM memberships m
       JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = $1
      ORDER BY lower(u.name), u.id`,
    [workspace],
  );
  return rows
    .filter((row) => !withinDomains(readText(row, "email"), domains))
    .map((row) => ({
      id: readText(row, "id"),
      name: readText(row, "name"),
      email: readText(row, "email"),
      role: readText(row, "role"),
      // Its own place, which Remove those outside takes; one its groups alone give follows them.
      own: readTextOrNull(row, "own_role") !== "none",
    }));
}

export function registerSharing(app: FastifyInstance, context: EnterpriseContext): void {
  const { db, whenOn, events, disconnect, permissions } = context;
  const account = signedIn(db);
  const preHandler = [whenOn, account];
  const admins = (what: string) => ({ preHandler: [whenOn, account, instanceAdmin(what)] });

  /** The workspace, when the account is one of its owners; else why not. */
  async function owned(through: Queryable, userId: string, workspace: string): Promise<string> {
    const place = await placeOf(through, permissions, userId, workspace);
    if (place === undefined) throw new Refused(404, noWorkspace);
    if (place.role !== "owner") throw new Refused(403, ownersOnly);
    return workspace;
  }

  app.get<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/sharing",
    { schema: { params: workspaceParams }, preHandler },
    (request, reply) =>
      refusing(reply, async () => {
        const workspace = await owned(
          db,
          accountOf(request).id,
          request.params.workspace.toLowerCase(),
        );
        const sharing = await sharingOf(db, workspace);
        return {
          domains: sharing.owners,
          holds: sharing.domains,
          setBy: sharing.setBy,
          outside: await outside(db, workspace, sharing.domains),
          offered: await serverDomains(db),
        };
      }),
  );

  app.put<{ Params: WorkspaceParams; Body: { readonly domains: readonly string[] } }>(
    "/api/workspaces/:workspace/sharing",
    { schema: { params: workspaceParams, body: domainsBody }, preHandler },
    (request, reply) =>
      refusing(reply, async () => {
        const domains = given(request.body.domains);
        const me = accountOf(request).id;
        const closing = await db.transaction(async (tx) => {
          const workspace = await owned(tx, me, request.params.workspace.toLowerCase());
          await tx.query("SELECT id FROM workspaces WHERE id = $1 FOR UPDATE", [workspace]);
          const before = await sharingOf(tx, workspace);
          if (before.setBy === "instance" || before.setBy === "every") {
            throw new Refused(
              409,
              "An instance admin sets this workspace's sharing domains: they hold over its owners'.",
            );
          }
          if (before.owners.join(",") === domains.join(",")) return new Set<string>();
          await tx.query(
            `INSERT INTO workspace_sharing (workspace_id, owner_domains) VALUES ($1, $2)
             ON CONFLICT (workspace_id) DO UPDATE SET owner_domains = excluded.owner_domains,
                 updated_at = now()`,
            [workspace, domains],
          );
          const changer = {
            actor: accountActor(me),
            origin: originOf(request),
            events,
            permissions,
          };
          await events.emit(
            tx,
            {
              action: "sharing.domains_changed",
              actor: changer.actor,
              workspace,
              target: { type: "workspace", id: workspace },
              details: { by: "owners", from: [...before.owners], to: domains },
            },
            changer.origin,
          );
          return settleWorkspaces(tx, changer, [workspace]);
        });
        for (const person of closing) disconnect(person);
        return { domains };
      }),
  );

  app.post<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/sharing/remove-outside",
    { schema: { params: workspaceParams }, preHandler },
    (request, reply) =>
      refusing(reply, async () => {
        const me = accountOf(request).id;
        const removed = await db.transaction(async (tx) => {
          const workspace = await owned(tx, me, request.params.workspace.toLowerCase());
          await tx.query("SELECT id FROM workspaces WHERE id = $1 FOR UPDATE", [workspace]);
          const domains = await permissions.domainsOf(tx, workspace);
          if (domains === null) throw new Refused(409, "This workspace shares with anyone.");
          const people = (await outside(tx, workspace, domains)).filter((person) => person.own);
          // A workspace keeps an active owner: owners outside go only while one stays.
          const { rows: owners } = await tx.query(
            `SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id
              WHERE m.workspace_id = $1 AND m.role = 'owner' AND u.deactivated_at IS NULL`,
            [workspace],
          );
          const staying = owners.filter((row) =>
            withinDomains(readText(row, "email"), domains),
          ).length;
          const gone: string[] = [];
          for (const person of people) {
            if (person.role === "owner" && staying === 0) continue;
            await deleteMembership(tx, workspace, person.id);
            await events.emit(
              tx,
              {
                action: "member.removed",
                actor: accountActor(me),
                workspace,
                target: { type: "account", id: person.id },
                details: { role: person.role, via: "domains" },
              },
              originOf(request),
            );
            gone.push(person.id);
          }
          return gone;
        });
        for (const person of removed) disconnect(person);
        return { removed: removed.length };
      }),
  );

  app.get("/api/admin/sharing", admins("see the workspaces' sharing domains"), async () => {
    const { rows } = await db.query(
      `SELECT w.id, w.name, s.admin_domains FROM workspace_sharing s
         JOIN workspaces w ON w.id = s.workspace_id
        WHERE s.admin_domains IS NOT NULL
        ORDER BY lower(w.name), w.id`,
    );
    // The workspaces to set apart, as the console offers them.
    const { rows: all } = await db.query(
      `SELECT id, name FROM workspaces ORDER BY lower(name), id LIMIT ${String(mostListed)}`,
    );
    return {
      every: await everyDomains(db),
      apart: rows.map((row) => ({
        workspace: { id: readText(row, "id"), name: readText(row, "name") },
        domains: Array.isArray(row.admin_domains) ? row.admin_domains.map(String) : [],
      })),
      offered: await serverDomains(db),
      workspaces: all.map((row) => ({ id: readText(row, "id"), name: readText(row, "name") })),
    };
  });

  /** An instance admin's change of domains, told of and settled where it holds. */
  async function adminChange(
    request: FastifyRequest,
    work: (tx: Queryable) => Promise<
      | {
          readonly workspaces: readonly string[];
          readonly workspace?: string;
          readonly from: readonly string[] | null;
          readonly to: readonly string[] | null;
        }
      | undefined
    >,
  ): Promise<void> {
    const closing = await db.transaction(async (tx) => {
      const done = await work(tx);
      if (done === undefined) return new Set<string>();
      const changer = {
        actor: accountActor(accountOf(request).id),
        origin: originOf(request),
        events,
        permissions,
      };
      await events.emit(
        tx,
        {
          action: "sharing.domains_changed",
          actor: changer.actor,
          ...(done.workspace === undefined ? {} : { workspace: done.workspace }),
          target:
            done.workspace === undefined
              ? { type: "sharing", id: "every" }
              : { type: "workspace", id: done.workspace },
          details: {
            by: "instance",
            scope: done.workspace === undefined ? "every" : "workspace",
            from: done.from === null ? null : [...done.from],
            to: done.to === null ? null : [...done.to],
          },
        },
        changer.origin,
      );
      return settleWorkspaces(tx, changer, done.workspaces);
    });
    for (const person of closing) disconnect(person);
  }

  app.put<{ Body: { readonly domains: readonly string[] } }>(
    "/api/admin/sharing",
    { schema: { body: domainsBody }, ...admins("set the workspaces' sharing domains") },
    (request, reply) =>
      refusing(reply, async () => {
        const domains = given(request.body.domains);
        await adminChange(request, async (tx) => {
          const from = await everyDomains(tx);
          if (from.join(",") === domains.join(",")) return undefined;
          await tx.query(
            `INSERT INTO instance_settings (key, value) VALUES ($1, $2::jsonb)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`,
            [everyDomainsKey, JSON.stringify(domains)],
          );
          const { rows } = await tx.query("SELECT id FROM workspaces");
          return { workspaces: rows.map((row) => readText(row, "id")), from, to: domains };
        });
        return { every: domains };
      }),
  );

  /** Sets a workspace apart with domains of an instance admin's, an empty list for anyone; or, with none, puts it back. */
  async function setApart(
    request: FastifyRequest<{ Params: WorkspaceParams }>,
    domains: readonly string[] | null,
  ): Promise<void> {
    const workspace = request.params.workspace.toLowerCase();
    await adminChange(request, async (tx) => {
      const { rows: found } = await tx.query("SELECT 1 FROM workspaces WHERE id = $1", [workspace]);
      if (found.length === 0) throw new Refused(404, "There is no such workspace.");
      const { rows } = await tx.query(
        "SELECT admin_domains FROM workspace_sharing WHERE workspace_id = $1 FOR UPDATE",
        [workspace],
      );
      const before: unknown = rows[0]?.admin_domains;
      const from = Array.isArray(before) ? before.map(String) : null;
      if (domains === null && from === null) {
        throw new Refused(404, "This workspace is not set apart.");
      }
      if (domains !== null && from !== null && from.join(",") === domains.join(",")) {
        return undefined;
      }
      await tx.query(
        `INSERT INTO workspace_sharing (workspace_id, admin_domains) VALUES ($1, $2)
         ON CONFLICT (workspace_id) DO UPDATE SET admin_domains = excluded.admin_domains,
             updated_at = now()`,
        [workspace, domains],
      );
      return { workspaces: [workspace], workspace, from, to: domains };
    });
  }

  app.put<{ Params: WorkspaceParams; Body: { readonly domains: readonly string[] } }>(
    "/api/admin/sharing/workspaces/:workspace",
    {
      schema: { params: workspaceParams, body: domainsBody },
      ...admins("set the workspaces' sharing domains"),
    },
    (request, reply) =>
      refusing(reply, async () => {
        const domains = given(request.body.domains);
        await setApart(request, domains);
        return { workspace: request.params.workspace.toLowerCase(), domains };
      }),
  );

  app.delete<{ Params: WorkspaceParams }>(
    "/api/admin/sharing/workspaces/:workspace",
    { schema: { params: workspaceParams }, ...admins("set the workspaces' sharing domains") },
    (request, reply) =>
      refusing(reply, async () => {
        await setApart(request, null);
        return reply.code(204).send();
      }),
  );
}
