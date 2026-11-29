// The console's routes of advanced permissions (ADR 0089), for instance
// admins: a directory's groups offered to workspaces for access alone,
// which place no one, and what turning the feature off changes, which the
// Features page says before it does.
import type { Queryable } from "@nether/server/src/db.ts";
import { readNumber, readText } from "@nether/server/src/db.ts";
import type { EnterpriseContext } from "@nether/server/src/enterprise.ts";
import { accountActor, originOf } from "@nether/server/src/events.ts";
import { instanceAdmin } from "@nether/server/src/features.ts";
import { dropUngrantable } from "@nether/server/src/groups.ts";
import { uuidField } from "@nether/server/src/http.ts";
import { accountOf, signedIn } from "@nether/server/src/sessions.ts";
import type { FastifyInstance } from "fastify";
import { Refused, refusing } from "./refusals.ts";

/** The most workspaces and groups the console lists to offer. */
const mostListed = 1000;

const offerParams = {
  type: "object",
  required: ["group", "workspace"],
  properties: { group: uuidField, workspace: uuidField },
} as const;

interface OfferParams {
  readonly group: string;
  readonly workspace: string;
}

/** How many members hold a custom role, their own or a group's, and how many grants are groups'. */
export async function heldByPermissions(
  db: Queryable,
): Promise<{ readonly customRoles: number; readonly groupGrants: number }> {
  const { rows } = await db.query(
    `SELECT (SELECT count(*)::integer FROM memberships m
              WHERE m.custom_role IS NOT NULL
                 OR EXISTS (SELECT 1 FROM group_workspaces gw
                              JOIN group_members gm ON gm.group_id = gw.group_id
                             WHERE gw.workspace_id = m.workspace_id AND gm.user_id = m.user_id
                               AND gw.custom_role IS NOT NULL)) AS custom_roles,
            (SELECT count(*)::integer FROM unit_group_grants) AS group_grants`,
  );
  return {
    customRoles: readNumber(rows[0], "custom_roles"),
    groupGrants: readNumber(rows[0], "group_grants"),
  };
}

export function registerConsole(app: FastifyInstance, context: EnterpriseContext): void {
  const { db, whenOn, events, disconnect } = context;
  const account = signedIn(db);
  const admins = (what: string) => ({ preHandler: [whenOn, account, instanceAdmin(what)] });

  app.get("/api/admin/permissions/held", admins("see what advanced permissions hold"), () =>
    heldByPermissions(db),
  );

  app.get("/api/admin/group-offers", admins("see the groups offered to workspaces"), async () => {
    const { rows: offers } = await db.query(
      `SELECT g.id AS group_id, g.name AS group_name, d.id AS directory_id,
              d.name AS directory_name, w.id AS workspace_id, w.name AS workspace_name
         FROM group_offers o
         JOIN groups g ON g.id = o.group_id
         JOIN directories d ON d.id = g.directory_id
         JOIN workspaces w ON w.id = o.workspace_id
        ORDER BY lower(g.name), g.id, lower(w.name), w.id`,
    );
    const { rows: groups } = await db.query(
      `SELECT g.id, g.name, d.id AS directory_id, d.name AS directory_name
         FROM groups g JOIN directories d ON d.id = g.directory_id
        ORDER BY lower(g.name), g.id LIMIT ${String(mostListed)}`,
    );
    const { rows: workspaces } = await db.query(
      `SELECT id, name FROM workspaces ORDER BY lower(name), id LIMIT ${String(mostListed)}`,
    );
    return {
      offers: offers.map((row) => ({
        group: {
          id: readText(row, "group_id"),
          name: readText(row, "group_name"),
          directory: { id: readText(row, "directory_id"), name: readText(row, "directory_name") },
        },
        workspace: { id: readText(row, "workspace_id"), name: readText(row, "workspace_name") },
      })),
      groups: groups.map((row) => ({
        id: readText(row, "id"),
        name: readText(row, "name"),
        directory: { id: readText(row, "directory_id"), name: readText(row, "directory_name") },
      })),
      workspaces: workspaces.map((row) => ({
        id: readText(row, "id"),
        name: readText(row, "name"),
      })),
    };
  });

  app.put<{ Params: OfferParams }>(
    "/api/admin/group-offers/:group/:workspace",
    { schema: { params: offerParams }, ...admins("offer groups to workspaces") },
    async (request, reply) => {
      const group = request.params.group.toLowerCase();
      const workspace = request.params.workspace.toLowerCase();
      return refusing(reply, async () => {
        await db.transaction(async (tx) => {
          const { rows: found } = await tx.query(
            "SELECT name FROM groups WHERE id = $1 AND directory_id IS NOT NULL",
            [group],
          );
          if (found[0] === undefined) throw new Refused(404, "There is no such directory group.");
          const { rows: there } = await tx.query("SELECT 1 FROM workspaces WHERE id = $1", [
            workspace,
          ]);
          if (there.length === 0) throw new Refused(404, "There is no such workspace.");
          const { rows: made } = await tx.query(
            `INSERT INTO group_offers (group_id, workspace_id) VALUES ($1, $2)
             ON CONFLICT DO NOTHING RETURNING group_id`,
            [group, workspace],
          );
          if (made.length === 0) return;
          await events.emit(
            tx,
            {
              action: "group.workspace_set",
              actor: accountActor(accountOf(request).id),
              workspace,
              target: { type: "group", id: group, name: readText(found[0], "name") },
              details: { access: true },
            },
            originOf(request),
          );
        });
        return reply.code(204).send();
      });
    },
  );

  app.delete<{ Params: OfferParams }>(
    "/api/admin/group-offers/:group/:workspace",
    { schema: { params: offerParams }, ...admins("offer groups to workspaces") },
    async (request, reply) => {
      const group = request.params.group.toLowerCase();
      const workspace = request.params.workspace.toLowerCase();
      return refusing(reply, async () => {
        const closing = await db.transaction(async (tx) => {
          const { rows } = await tx.query(
            `DELETE FROM group_offers o USING groups g
              WHERE g.id = o.group_id AND o.group_id = $1 AND o.workspace_id = $2
              RETURNING g.name`,
            [group, workspace],
          );
          if (rows[0] === undefined) throw new Refused(404, "The group is not offered there.");
          await events.emit(
            tx,
            {
              action: "group.workspace_removed",
              actor: accountActor(accountOf(request).id),
              workspace,
              target: { type: "group", id: group, name: readText(rows[0], "name") },
              details: { access: true },
            },
            originOf(request),
          );
          // Its grants there go with it, unless it is mapped there too.
          return dropUngrantable(tx, group, workspace);
        });
        for (const person of closing) disconnect(person);
        return reply.code(204).send();
      });
    },
  );
}
