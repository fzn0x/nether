// Groups granted teamspaces and pages (ADR 0089): the groups a workspace
// may grant to, its own groups and their members, and groups' grants on
// its units. A workspace's own groups are made by those whose role manages
// members; changing one's members takes full access to everything it is
// granted too, so no one adds themselves to a group granted a page kept
// from them. A group is granted a teamspace or a shared page by anyone with
// full access to it, as a person is; its full access keeps no unit managed.
// Core reads the grants in `accessible()` and settles places through
// `groupChanged()`; these routes write them.
import type { Queryable } from "@nether/server/src/db.ts";
import { readNumber, readText, readTextOrNull } from "@nether/server/src/db.ts";
import type { EnterpriseContext } from "@nether/server/src/enterprise.ts";
import { accountActor, originOf } from "@nether/server/src/events.ts";
import { grantable, groupChanged } from "@nether/server/src/groups.ts";
import { fail, uuidField } from "@nether/server/src/http.ts";
import { type Place, placeOf, seesMembers } from "@nether/server/src/places.ts";
import { accountOf, signedIn } from "@nether/server/src/sessions.ts";
import { type Level, accessible } from "@nether/server/src/units.ts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Refused, hasControl, refusing } from "./refusals.ts";

/** The most groups of its own a workspace has. */
export const mostGroups = 200;

const levels = ["full", "edit", "comment", "view"] as const;

const workspaceParams = {
  type: "object",
  required: ["workspace"],
  properties: { workspace: uuidField },
} as const;

const groupParams = {
  type: "object",
  required: ["workspace", "group"],
  properties: { workspace: uuidField, group: uuidField },
} as const;

const memberParams = {
  type: "object",
  required: ["workspace", "group", "user"],
  properties: { workspace: uuidField, group: uuidField, user: uuidField },
} as const;

const unitParams = {
  type: "object",
  required: ["workspace", "unit"],
  properties: { workspace: uuidField, unit: uuidField },
} as const;

const grantParams = {
  type: "object",
  required: ["workspace", "unit", "group"],
  properties: { workspace: uuidField, unit: uuidField, group: uuidField },
} as const;

const nameField = { type: "string", minLength: 1, maxLength: 100 } as const;

const newGroupBody = {
  type: "object",
  required: ["name"],
  additionalProperties: false,
  properties: {
    name: nameField,
    members: { type: "array", maxItems: 1000, items: uuidField },
  },
} as const;

const renameBody = {
  type: "object",
  required: ["name"],
  additionalProperties: false,
  properties: { name: nameField },
} as const;

const levelBody = {
  type: "object",
  required: ["level"],
  additionalProperties: false,
  properties: { level: { type: "string", enum: levels } },
} as const;

interface WorkspaceParams {
  readonly workspace: string;
}

interface GroupParams extends WorkspaceParams {
  readonly group: string;
}

interface MemberParams extends GroupParams {
  readonly user: string;
}

interface UnitParams extends WorkspaceParams {
  readonly unit: string;
}

interface GrantParams extends UnitParams {
  readonly group: string;
}

const noWorkspace = "This account is in no such workspace.";
const noGroup = "This workspace has no such group of its own.";
const notManaging = "Your role in this workspace manages no groups.";

/** A group as a workspace may grant to it. */
interface GrantableGroup {
  readonly id: string;
  readonly name: string;
  /** A workspace's own group, or a directory's. */
  readonly kind: "workspace" | "directory";
  readonly directory: { readonly id: string; readonly name: string } | null;
  /** The role a directory's group gives here, when it is mapped; none when it is offered for access alone. */
  readonly role: string | null;
  /** How many of its members are in the workspace. */
  readonly members: number;
}

/** A group's name as kept: trimmed, with nothing that does not print; or why not. */
function nameOf(given: string): string | Refused {
  const name = given.trim();
  if (name === "" || hasControl(name)) {
    return new Refused(400, "A group's name is 1 to 100 characters, with none that do not print.");
  }
  return name;
}

/** The groups a workspace may grant to: its own, and a directory's mapped or offered to it. */
async function grantableGroups(db: Queryable, workspace: string): Promise<GrantableGroup[]> {
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.workspace_id, d.id AS directory_id, d.name AS directory_name,
            gw.role,
            (SELECT count(*)::integer FROM group_members gm
               JOIN memberships m ON m.user_id = gm.user_id AND m.workspace_id = $1
              WHERE gm.group_id = g.id) AS members
       FROM groups g
       LEFT JOIN directories d ON d.id = g.directory_id
       LEFT JOIN group_workspaces gw ON gw.group_id = g.id AND gw.workspace_id = $1
      WHERE g.workspace_id = $1 OR gw.group_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM group_offers o WHERE o.group_id = g.id AND o.workspace_id = $1)
      ORDER BY lower(g.name), g.id`,
    [workspace],
  );
  return rows.map((row) => {
    const directory = readTextOrNull(row, "directory_id");
    return {
      id: readText(row, "id"),
      name: readText(row, "name"),
      kind: readTextOrNull(row, "workspace_id") === null ? "directory" : "workspace",
      directory:
        directory === null ? null : { id: directory, name: readText(row, "directory_name") },
      role: readTextOrNull(row, "role"),
      members: readNumber(row, "members"),
    };
  });
}

/** A workspace's own group, locked for the rest of the transaction; undefined when it has none such. */
async function lockOwnGroup(
  tx: Queryable,
  workspace: string,
  group: string,
): Promise<{ readonly id: string; readonly name: string } | undefined> {
  const { rows } = await tx.query(
    "SELECT id, name FROM groups WHERE id = $1 AND workspace_id = $2 FOR UPDATE",
    [group, workspace],
  );
  const row = rows[0];
  return row === undefined ? undefined : { id: readText(row, "id"), name: readText(row, "name") };
}

/** A group's members, in order. */
async function membersOf(db: Queryable, group: string): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT user_id FROM group_members WHERE group_id = $1 ORDER BY user_id",
    [group],
  );
  return rows.map((row) => readText(row, "user_id"));
}

export function registerGroups(app: FastifyInstance, context: EnterpriseContext): void {
  const { db, whenOn, events, disconnect, permissions } = context;
  const account = signedIn(db);
  const preHandler = [whenOn, account];

  /** The account's place, as one whose role manages the workspace's groups; or why not. */
  async function manager(
    request: FastifyRequest<{ Params: WorkspaceParams }>,
  ): Promise<{ readonly workspace: string; readonly place: Place } | Refused> {
    const workspace = request.params.workspace.toLowerCase();
    const place = await placeOf(db, permissions, accountOf(request).id, workspace);
    if (place === undefined) return new Refused(404, noWorkspace);
    if (place.settings.members !== "manage") return new Refused(403, notManaging);
    return { workspace, place };
  }

  app.get<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/groups",
    { schema: { params: workspaceParams }, preHandler },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const place = await placeOf(db, permissions, accountOf(request).id, workspace);
      if (place === undefined) return fail(reply, 404, noWorkspace);
      if (!seesMembers(place.settings)) {
        return fail(reply, 403, "Your role in this workspace sees no one's groups.");
      }
      const groups = await grantableGroups(db, workspace);
      // A workspace's own groups name their members to those who manage them.
      const manages = place.settings.members === "manage";
      return {
        groups: await Promise.all(
          groups.map(async (group) =>
            manages && group.kind === "workspace"
              ? { ...group, people: await membersOf(db, group.id) }
              : group,
          ),
        ),
      };
    },
  );

  app.post<{ Params: WorkspaceParams; Body: { name: string; members?: string[] } }>(
    "/api/workspaces/:workspace/groups",
    { schema: { params: workspaceParams, body: newGroupBody }, preHandler },
    async (request, reply) => {
      const managing = await manager(request);
      if (managing instanceof Refused) return fail(reply, managing.status, managing.message);
      const { workspace } = managing;
      const name = nameOf(request.body.name);
      if (name instanceof Refused) return fail(reply, name.status, name.message);
      const people = [
        ...new Set((request.body.members ?? []).map((id) => id.toLowerCase())),
      ].sort();
      return refusing(reply, async () => {
        const id = crypto.randomUUID();
        await db.transaction(async (tx) => {
          // Counted under the workspace's lock, so two at once cannot pass the most.
          await tx.query("SELECT id FROM workspaces WHERE id = $1 FOR UPDATE", [workspace]);
          const { rows: counted } = await tx.query(
            "SELECT count(*)::integer AS count FROM groups WHERE workspace_id = $1",
            [workspace],
          );
          if (readNumber(counted[0], "count") >= mostGroups) {
            throw new Refused(
              409,
              `A workspace has at most ${String(mostGroups)} groups of its own.`,
            );
          }
          const { rows: taken } = await tx.query(
            "SELECT 1 FROM groups WHERE workspace_id = $1 AND lower(name) = lower($2)",
            [workspace, name],
          );
          if (taken.length > 0) throw new Refused(409, "A group here has that name already.");
          await checkMembers(tx, workspace, people);
          await tx.query("INSERT INTO groups (id, workspace_id, name) VALUES ($1, $2, $3)", [
            id,
            workspace,
            name,
          ]);
          const actor = accountActor(accountOf(request).id);
          await events.emit(
            tx,
            {
              action: "group.created",
              actor,
              workspace,
              target: { type: "group", id, name },
              details: { members: people.length },
            },
            originOf(request),
          );
          for (const user of people) {
            await tx.query("INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)", [
              id,
              user,
            ]);
            await events.emit(
              tx,
              {
                action: "group.member_added",
                actor,
                workspace,
                target: { type: "account", id: user },
                details: { group: { id, name } },
              },
              originOf(request),
            );
          }
        });
        return reply.code(201).send({ id, name, kind: "workspace", people });
      });
    },
  );

  app.patch<{ Params: GroupParams; Body: { name: string } }>(
    "/api/workspaces/:workspace/groups/:group",
    { schema: { params: groupParams, body: renameBody }, preHandler },
    async (request, reply) => {
      const managing = await manager(request);
      if (managing instanceof Refused) return fail(reply, managing.status, managing.message);
      const { workspace } = managing;
      const name = nameOf(request.body.name);
      if (name instanceof Refused) return fail(reply, name.status, name.message);
      const id = request.params.group.toLowerCase();
      return refusing(reply, async () => {
        await db.transaction(async (tx) => {
          const group = await lockOwnGroup(tx, workspace, id);
          if (group === undefined) throw new Refused(404, noGroup);
          if (group.name === name) return;
          const { rows: taken } = await tx.query(
            `SELECT 1 FROM groups WHERE workspace_id = $1 AND lower(name) = lower($2) AND id <> $3`,
            [workspace, name, id],
          );
          if (taken.length > 0) throw new Refused(409, "A group here has that name already.");
          await tx.query("UPDATE groups SET name = $2, updated_at = now() WHERE id = $1", [
            id,
            name,
          ]);
          await events.emit(
            tx,
            {
              action: "group.changed",
              actor: accountActor(accountOf(request).id),
              workspace,
              target: { type: "group", id, name },
              details: { from: group.name, to: name },
            },
            originOf(request),
          );
        });
        return { id, name };
      });
    },
  );

  /** Refuses a change to a group's members by one without full access to all it is granted. */
  async function holdsAllGranted(
    tx: Queryable,
    userId: string,
    workspace: string,
    group: string,
  ): Promise<void> {
    const { rows } = await tx.query(
      `SELECT gg.unit_id FROM unit_group_grants gg JOIN units u ON u.id = gg.unit_id
        WHERE gg.group_id = $1 AND u.workspace_id = $2`,
      [group, workspace],
    );
    if (rows.length === 0) return;
    const { levels: found } = await accessible(tx, permissions, userId, workspace);
    if (rows.some((row) => found.get(readText(row, "unit_id")) !== "full")) {
      throw new Refused(
        403,
        "Changing this group's members takes full access to everything it is granted.",
      );
    }
  }

  /** Adds someone to one of the workspace's own groups, or takes them out. */
  const changeMember =
    (adding: boolean) =>
    async (request: FastifyRequest<{ Params: MemberParams }>, reply: FastifyReply) => {
      const managing = await manager(request);
      if (managing instanceof Refused) return fail(reply, managing.status, managing.message);
      const { workspace } = managing;
      const me = accountOf(request).id;
      const id = request.params.group.toLowerCase();
      const user = request.params.user.toLowerCase();
      return refusing(reply, async () => {
        const closing = await db.transaction(async (tx) => {
          const group = await lockOwnGroup(tx, workspace, id);
          if (group === undefined) throw new Refused(404, noGroup);
          await holdsAllGranted(tx, me, workspace, id);
          if (adding) {
            await checkMembers(tx, workspace, [user]);
            const { rows } = await tx.query(
              `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
                 ON CONFLICT DO NOTHING RETURNING user_id`,
              [id, user],
            );
            if (rows.length === 0) return new Set<string>();
          } else {
            const { rows } = await tx.query(
              "DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 RETURNING user_id",
              [id, user],
            );
            if (rows.length === 0) throw new Refused(404, "This person is not in the group.");
          }
          const actor = accountActor(me);
          await events.emit(
            tx,
            {
              action: adding ? "group.member_added" : "group.member_removed",
              actor,
              workspace,
              target: { type: "account", id: user },
              details: { group: { id, name: group.name } },
            },
            originOf(request),
          );
          return groupChanged(
            tx,
            group,
            [user],
            { actor, origin: originOf(request), permissions },
            events,
          );
        });
        for (const person of closing) disconnect(person);
        return adding ? { group: id, user } : reply.code(204).send();
      });
    };
  const memberPath = "/api/workspaces/:workspace/groups/:group/members/:user";
  app.put<{ Params: MemberParams }>(
    memberPath,
    { schema: { params: memberParams }, preHandler },
    changeMember(true),
  );
  app.delete<{ Params: MemberParams }>(
    memberPath,
    { schema: { params: memberParams }, preHandler },
    changeMember(false),
  );

  app.delete<{ Params: GroupParams }>(
    "/api/workspaces/:workspace/groups/:group",
    { schema: { params: groupParams }, preHandler },
    async (request, reply) => {
      const managing = await manager(request);
      if (managing instanceof Refused) return fail(reply, managing.status, managing.message);
      const { workspace } = managing;
      const me = accountOf(request).id;
      const id = request.params.group.toLowerCase();
      return refusing(reply, async () => {
        const closing = await db.transaction(async (tx) => {
          const group = await lockOwnGroup(tx, workspace, id);
          if (group === undefined) throw new Refused(404, noGroup);
          await holdsAllGranted(tx, me, workspace, id);
          const members = await membersOf(tx, id);
          const { rows: granted } = await tx.query(
            "SELECT 1 FROM unit_group_grants WHERE group_id = $1 LIMIT 1",
            [id],
          );
          // Its members and grants go with it.
          await tx.query("DELETE FROM groups WHERE id = $1", [id]);
          await events.emit(
            tx,
            {
              action: "group.deleted",
              actor: accountActor(me),
              workspace,
              target: { type: "group", id, name: group.name },
              details: { members: members.length },
            },
            originOf(request),
          );
          return granted.length > 0 ? members : [];
        });
        for (const person of closing) disconnect(person);
        return reply.code(204).send();
      });
    },
  );

  // Groups' grants on a unit, for anyone who opens it, each with how many of
  // its members are here; and to those with full access, which of them, so
  // the Share dialog marks a person who also has access through a group.
  app.get<{ Params: UnitParams }>(
    "/api/workspaces/:workspace/units/:unit/groups",
    { schema: { params: unitParams }, preHandler },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const unit = request.params.unit.toLowerCase();
      const { levels: found } = await accessible(db, permissions, accountOf(request).id, workspace);
      const level = found.get(unit);
      if (level === undefined) return fail(reply, 404, "This account opens no such unit here.");
      const { rows } = await db.query(
        `SELECT g.id, g.name, g.workspace_id, gg.level,
                coalesce((SELECT array_agg(gm.user_id::text ORDER BY gm.user_id) FROM group_members gm
                            JOIN memberships m ON m.user_id = gm.user_id AND m.workspace_id = $2
                           WHERE gm.group_id = g.id), '{}') AS people
           FROM unit_group_grants gg
           JOIN groups g ON g.id = gg.group_id
          WHERE gg.unit_id = $1
          ORDER BY lower(g.name), g.id`,
        [unit, workspace],
      );
      return {
        groups: rows.map((row) => {
          const people = Array.isArray(row.people) ? row.people.map(String) : [];
          return {
            id: readText(row, "id"),
            name: readText(row, "name"),
            kind: readTextOrNull(row, "workspace_id") === null ? "directory" : "workspace",
            level: readText(row, "level"),
            members: people.length,
            ...(level === "full" ? { people } : {}),
          };
        }),
      };
    },
  );

  /** A unit the account has full access to, a teamspace or a shared page; or why not. */
  async function managedUnit(
    userId: string,
    workspace: string,
    unit: string,
  ): Promise<{ readonly id: string; readonly kind: string } | Refused> {
    const { levels: found, units, place } = await accessible(db, permissions, userId, workspace);
    if (place === undefined) return new Refused(404, noWorkspace);
    const kept = units.get(unit);
    const level = found.get(unit);
    if (kept === undefined || level === undefined || kept.kind === "private") {
      return new Refused(404, "This account has no such teamspace or shared page here.");
    }
    if (level !== "full") return new Refused(403, "Granting it takes full access to it.");
    return { id: kept.id, kind: kept.kind };
  }

  app.put<{ Params: GrantParams; Body: { level: Level } }>(
    "/api/workspaces/:workspace/units/:unit/groups/:group",
    { schema: { params: grantParams, body: levelBody }, preHandler },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const unit = await managedUnit(me, workspace, request.params.unit.toLowerCase());
      if (unit instanceof Refused) return fail(reply, unit.status, unit.message);
      const id = request.params.group.toLowerCase();
      const { level } = request.body;
      return refusing(reply, async () => {
        const name = await db.transaction(async (tx) => {
          const { rows: found } = await tx.query("SELECT name FROM groups WHERE id = $1", [id]);
          if (found[0] === undefined || !(await grantable(tx, id, workspace))) {
            throw new Refused(404, "This workspace may grant to no such group.");
          }
          const groupName = readText(found[0], "name");
          const { rows: before } = await tx.query(
            "SELECT level FROM unit_group_grants WHERE unit_id = $1 AND group_id = $2 FOR UPDATE",
            [unit.id, id],
          );
          const from = before[0] === undefined ? null : readText(before[0], "level");
          if (from === level) return undefined;
          await tx.query(
            `INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, $3)
             ON CONFLICT (unit_id, group_id) DO UPDATE SET level = excluded.level`,
            [unit.id, id, level],
          );
          await events.emit(
            tx,
            {
              action: "grant.set",
              actor: accountActor(me),
              workspace,
              target: { type: "group", id, name: groupName },
              details: { unit: unit.id, kind: unit.kind, from, to: level },
            },
            originOf(request),
          );
          return groupName;
        });
        if (name !== undefined) for (const person of await membersOf(db, id)) disconnect(person);
        return { group: id, level };
      });
    },
  );

  app.delete<{ Params: GrantParams }>(
    "/api/workspaces/:workspace/units/:unit/groups/:group",
    { schema: { params: grantParams }, preHandler },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const unit = await managedUnit(me, workspace, request.params.unit.toLowerCase());
      if (unit instanceof Refused) return fail(reply, unit.status, unit.message);
      const id = request.params.group.toLowerCase();
      return refusing(reply, async () => {
        await db.transaction(async (tx) => {
          const { rows } = await tx.query(
            `DELETE FROM unit_group_grants gg USING groups g
              WHERE g.id = gg.group_id AND gg.unit_id = $1 AND gg.group_id = $2
              RETURNING gg.level, g.name`,
            [unit.id, id],
          );
          const row = rows[0];
          if (row === undefined) throw new Refused(404, "This group has no access here.");
          await events.emit(
            tx,
            {
              action: "grant.removed",
              actor: accountActor(me),
              workspace,
              target: { type: "group", id, name: readText(row, "name") },
              details: { unit: unit.id, kind: unit.kind, from: readText(row, "level") },
            },
            originOf(request),
          );
        });
        for (const person of await membersOf(db, id)) disconnect(person);
        return reply.code(204).send();
      });
    },
  );
}

/** Refuses members who are not in the workspace: a group's members are its members and guests. */
async function checkMembers(tx: Queryable, workspace: string, users: readonly string[]) {
  if (users.length === 0) return;
  const { rows } = await tx.query(
    "SELECT user_id FROM memberships WHERE workspace_id = $1 AND user_id = ANY($2::uuid[])",
    [workspace, users],
  );
  if (rows.length < users.length) {
    throw new Refused(400, "A group's members are the workspace's members and guests.");
  }
}
