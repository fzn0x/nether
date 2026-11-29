// Groups granted teamspaces and pages (ADR 0089). A workspace grants to
// the groups it may: a directory's group mapped to it, or offered to it for
// access alone, and its own groups. A grant reaches each member of the group
// who is in the workspace and may open the unit, while advanced permissions
// are on. Core keeps the rules; the permissions module's routes make the
// grants and the workspace's own groups, and the SCIM module and the LDAP
// pull change directories' groups through `groupChanged`.
import { type Queryable, readText } from "./db.ts";
import type { ServerEvents } from "./events.ts";
import { type GroupName, type Settler, settleMemberships } from "./members.ts";
import type { Level } from "./units.ts";

const levels: readonly Level[] = ["view", "comment", "edit", "full"];

/** The SQL that holds when group `g` may be granted in workspace `$w`: its own, mapped or offered. */
function grantableHere(w: string): string {
  return `(g.workspace_id = ${w}
      OR EXISTS (SELECT 1 FROM group_workspaces gw WHERE gw.group_id = g.id AND gw.workspace_id = ${w})
      OR EXISTS (SELECT 1 FROM group_offers o WHERE o.group_id = g.id AND o.workspace_id = ${w}))`;
}

/** Whether a group may be granted in a workspace: its own group, or a directory's mapped or offered there. */
export async function grantable(db: Queryable, group: string, workspace: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM groups g WHERE g.id = $1 AND ${grantableHere("$2")}`,
    [group, workspace],
  );
  return rows.length > 0;
}

/**
 * The highest level the account's groups are granted in each of a
 * workspace's units, as far as those groups may be granted there.
 */
export async function groupLevels(
  db: Queryable,
  userId: string,
  workspaceId: string,
): Promise<Map<string, Level>> {
  const { rows } = await db.query(
    `SELECT gg.unit_id, gg.level FROM unit_group_grants gg
       JOIN units u ON u.id = gg.unit_id
       JOIN group_members gm ON gm.group_id = gg.group_id
       JOIN groups g ON g.id = gg.group_id
      WHERE u.workspace_id = $1 AND gm.user_id = $2 AND ${grantableHere("$1")}`,
    [workspaceId, userId],
  );
  const found = new Map<string, Level>();
  for (const row of rows) {
    const unit = readText(row, "unit_id");
    const level = levels.find((each) => each === row.level);
    if (level === undefined) continue;
    const kept = found.get(unit);
    if (kept === undefined || levels.indexOf(level) > levels.indexOf(kept)) found.set(unit, level);
  }
  return found;
}

/**
 * Whether any of these groups gives what changes access with no role
 * changed: a custom role where it is mapped, or a grant. Their members'
 * connections then close as they join or leave.
 */
export async function givesAccess(db: Queryable, groups: readonly string[]): Promise<boolean> {
  if (groups.length === 0) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM group_workspaces WHERE group_id = ANY($1::uuid[]) AND custom_role IS NOT NULL
     UNION ALL
     SELECT 1 FROM unit_group_grants WHERE group_id = ANY($1::uuid[])
     LIMIT 1`,
    [groups],
  );
  return rows.length > 0;
}

/** The members of the groups granted any of these units, whose access a change to them changes. */
export async function groupGrantees(db: Queryable, units: readonly string[]): Promise<string[]> {
  if (units.length === 0) return [];
  const { rows } = await db.query(
    `SELECT DISTINCT gm.user_id FROM unit_group_grants gg
       JOIN group_members gm ON gm.group_id = gg.group_id
      WHERE gg.unit_id = ANY($1::uuid[])
      ORDER BY gm.user_id`,
    [units],
  );
  return rows.map((row) => readText(row, "user_id"));
}

/** A group's members, in order. */
async function membersOf(db: Queryable, group: string): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT user_id FROM group_members WHERE group_id = $1 ORDER BY user_id",
    [group],
  );
  return rows.map((row) => readText(row, "user_id"));
}

/**
 * After `users` joined or left a group, in the caller's transaction:
 * settles their places wherever the group gives one (ADR 0085), and gives
 * everyone whose access changed, for the caller to close their connections
 * once it commits: those whose place changed, and all of `users` when the
 * group gives a custom role or a grant, which change access with no role
 * changed.
 */
export async function groupChanged(
  tx: Queryable,
  group: GroupName,
  users: readonly string[],
  by: Settler,
  events: ServerEvents,
): Promise<Set<string>> {
  const { rows } = await tx.query(
    "SELECT workspace_id FROM group_workspaces WHERE group_id = $1 ORDER BY workspace_id",
    [group.id],
  );
  const places = users.flatMap((user) =>
    rows.map((row) => ({ workspace: readText(row, "workspace_id"), user })),
  );
  const changed = await settleMemberships(tx, places, { ...by, group }, events);
  if (await givesAccess(tx, [group.id])) for (const user of users) changed.add(user);
  return changed;
}

/**
 * Takes a group's grants in a workspace where it may be granted no more,
 * as removing its mapping or its offer does, in the caller's transaction;
 * gives its members, whose access went with them, or none when it had
 * no grant there.
 */
export async function dropUngrantable(
  tx: Queryable,
  group: string,
  workspace: string,
): Promise<string[]> {
  if (await grantable(tx, group, workspace)) return [];
  const { rows } = await tx.query(
    `DELETE FROM unit_group_grants gg USING units u
      WHERE u.id = gg.unit_id AND u.workspace_id = $2 AND gg.group_id = $1
      RETURNING gg.unit_id`,
    [group, workspace],
  );
  return rows.length === 0 ? [] : membersOf(tx, group);
}
