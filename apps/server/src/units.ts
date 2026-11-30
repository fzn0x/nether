// Sync units (ADR 0042): General, teamspaces, private spaces and shared
// pages, each with its own vault document and the people who may open it,
// at full access, edit, comment or view. Which unit a note is in is the
// server's record: a note it does not name is in General. A note moves
// between units only by a request the server checks.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { type Database, type Queryable, readText, readTextOrNull, readTime } from "./db.ts";
import { fail, uuidField } from "./http.ts";
import { accountOf, signedIn } from "./sessions.ts";
import { membership } from "./workspaces.ts";
import { type Permissions, type Place, cut, generalLevel, placeOf } from "./places.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";
import { groupGrantees, groupLevels } from "./groups.ts";
import { outsideDomains } from "./sharing.ts";

export type Level = "view" | "comment" | "edit" | "full";

const levels: readonly Level[] = ["view", "comment", "edit", "full"];

/**
 * What the units' routes ask of sync, so every app's lists stay in step
 * with a change only the server makes.
 */
export interface VaultEditor {
  /** Lists a unit's notes and files in another unit's vault document too. */
  merge(workspaceId: string, from: string, into: string): Promise<void>;
  /** Moves the notes and files under one folder of a unit's vault document to another. */
  rename(workspaceId: string, unit: string, from: string, to: string): Promise<void>;
}

/** General's key, beside the units' IDs. */
export const general = "general";

/** The higher of two levels; undefined is none. */
function higher(a: Level | undefined, b: Level | undefined): Level | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return levels.indexOf(a) >= levels.indexOf(b) ? a : b;
}

/** Whether a level may change a unit's notes. */
export function writesAt(level: Level | undefined): boolean {
  return level === "edit" || level === "full";
}

function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (levels as readonly string[]).includes(value);
}

/** A unit as the server keeps it. */
export interface Unit {
  readonly id: string;
  readonly kind: "team" | "private" | "page";
  readonly name: string | null;
  readonly ownerId: string | null;
  readonly rootNote: string | null;
  readonly parentId: string | null;
  readonly restricted: boolean;
}

function unitOf(row: Record<string, unknown>): Unit {
  const kind = readText(row, "kind");
  return {
    id: readText(row, "id"),
    kind: kind === "private" ? "private" : kind === "page" ? "page" : "team",
    name: readTextOrNull(row, "name"),
    ownerId: readTextOrNull(row, "owner_id"),
    rootNote: readTextOrNull(row, "root_note"),
    parentId: readTextOrNull(row, "parent_id"),
    restricted: row.restricted === true,
  };
}

/**
 * The units an account may open in a workspace, General's key among them,
 * each with its level, and its place there; empty, with no place, for one
 * not in the workspace. Its role's settings decide General's level, whether
 * it opens teamspaces, and the highest level anything opens at; while
 * advanced permissions are on, its groups' grants count beside its own,
 * restricted pages' too (ADR 0089).
 */
export async function accessible(
  db: Queryable,
  permissions: Permissions,
  userId: string,
  workspaceId: string,
): Promise<{
  readonly levels: Map<string, Level>;
  readonly units: Map<string, Unit>;
  readonly place: Place | undefined;
}> {
  const found = new Map<string, Level>();
  const place = await placeOf(db, permissions, userId, workspaceId);
  if (place === undefined) return { levels: found, units: new Map(), place };
  const { settings } = place;
  const { rows } = await db.query(
    `SELECT u.id, u.kind, u.name, u.owner_id, u.root_note, u.parent_id, u.restricted, g.level
       FROM units u LEFT JOIN unit_grants g ON g.unit_id = u.id AND g.user_id = $2
      WHERE u.workspace_id = $1`,
    [workspaceId, userId],
  );
  const units = new Map(rows.map((row) => [readText(row, "id"), unitOf(row)]));
  const granted = new Map(
    rows.flatMap((row) => (isLevel(row.level) ? [[readText(row, "id"), row.level] as const] : [])),
  );
  // What its groups are granted, the higher of theirs and its own, while
  // its address is at the workspace's domains.
  if (place.atDomains && (await permissions.on(db))) {
    for (const [id, level] of await groupLevels(db, userId, workspaceId)) {
      const own = granted.get(id);
      granted.set(id, higher(own, level) ?? level);
    }
  }
  // A guest's role opens no General; the others' open it at full access.
  const opened = generalLevel(settings);
  if (opened !== undefined) found.set(general, opened);
  const levelOf = (id: string | null, depth: number): Level | undefined => {
    if (id === null) return found.get(general);
    const unit = units.get(id);
    // A tree deeper than any vault's, or a loop, opens nothing.
    if (unit === undefined || depth > 64) return undefined;
    const grant = granted.get(id);
    if (unit.kind === "private") return unit.ownerId === userId ? "full" : undefined;
    if (unit.kind === "team") return settings.teamspaces === "none" ? undefined : grant;
    return unit.restricted ? grant : higher(grant, levelOf(unit.parentId, depth + 1));
  };
  for (const [id, unit] of units) {
    // A private space is its member's own, whatever their role's At most.
    const level = unit.kind === "private" ? levelOf(id, 0) : cut(levelOf(id, 0), settings);
    if (level !== undefined) found.set(id, level);
  }
  return { levels: found, units, place };
}

/** The unit a document belongs to: a vault document's own, or the one the record gives a note. */
export async function unitOfDocument(
  db: Queryable,
  workspaceId: string,
  document: string,
): Promise<string> {
  if (document === "vault") return general;
  if (document.startsWith("vault.")) return document.slice("vault.".length);
  // A note's comments are in the note's unit.
  const note = document.endsWith(".comments") ? document.slice(0, -".comments".length) : document;
  const { rows } = await db.query(
    "SELECT unit_id FROM note_units WHERE workspace_id = $1 AND note = $2",
    [workspaceId, note],
  );
  return rows.length === 0 ? general : readText(rows[0], "unit_id");
}

/** A unit's vault document's name, after the workspace's ID. */
export function vaultDocument(unit: string): string {
  return unit === general ? "vault" : `vault.${unit}`;
}

/** Whether a text has a control character, below the space. */
function hasControl(text: string): boolean {
  for (let at = 0; at < text.length; at++) {
    if (text.charCodeAt(at) < 0x20) return true;
  }
  return false;
}

/** A name a top-level folder can have on every system, and not `Private`, which private spaces take. */
function isFolderName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 200 &&
    !/[/\\:*?"<>|]/.test(name) &&
    !hasControl(name) &&
    !name.startsWith(".") &&
    !name.endsWith(".") &&
    !name.endsWith(" ") &&
    name.trim() === name &&
    name.toLowerCase() !== "private"
  );
}

interface WorkspaceParams {
  readonly workspace: string;
}

interface UnitParams extends WorkspaceParams {
  readonly unit: string;
}

interface GrantParams extends UnitParams {
  readonly user: string;
}

interface NoteParams extends WorkspaceParams {
  readonly note: string;
}

const workspaceParams = {
  type: "object",
  required: ["workspace"],
  properties: { workspace: uuidField },
} as const;

const unitParams = {
  type: "object",
  required: ["workspace", "unit"],
  properties: { workspace: uuidField, unit: uuidField },
} as const;

const grantParams = {
  type: "object",
  required: ["workspace", "unit", "user"],
  properties: { workspace: uuidField, unit: uuidField, user: uuidField },
} as const;

const noteParams = {
  type: "object",
  required: ["workspace", "note"],
  properties: { workspace: uuidField, note: uuidField },
} as const;

const nameBody = {
  type: "object",
  required: ["name"],
  additionalProperties: false,
  properties: { name: { type: "string", minLength: 1, maxLength: 200 } },
} as const;

const levelBody = {
  type: "object",
  required: ["level"],
  additionalProperties: false,
  properties: { level: { type: "string", enum: levels } },
} as const;

const placeBody = {
  type: "object",
  required: ["unit"],
  additionalProperties: false,
  properties: {
    unit: { type: "string", pattern: `^(general|${uuidField.pattern.slice(1, -1)})$` },
  },
} as const;

const pageBody = {
  type: "object",
  required: ["note"],
  additionalProperties: false,
  properties: { note: uuidField, restricted: { type: "boolean" } },
} as const;

const restrictedBody = {
  type: "object",
  required: ["restricted"],
  additionalProperties: false,
  properties: { restricted: { type: "boolean" } },
} as const;

const noWorkspace = "This account is in no such workspace.";
const noUnit = "This account has no such space or page here.";
const noMove = "Moving a note takes edit access where it is and where it goes.";
const badName =
  "A teamspace's name is its folder's: it has none of / \\ : * ? \" < > |, does not start with a dot, and is not Private.";

/** What the account may see of a unit, and how its app syncs it. */
function shown(id: string, unit: Unit | undefined, level: Level) {
  return {
    id,
    kind: unit?.kind ?? "general",
    level,
    document: vaultDocument(id),
    ...(unit?.kind === "team" ? { name: unit.name } : {}),
    ...(unit?.kind === "private" ? { folder: "Private" } : {}),
    ...(unit?.kind === "page" ? { rootNote: unit.rootNote, restricted: unit.restricted } : {}),
  };
}

/**
 * The units' routes. `changed` hears of each account whose access changed,
 * to close its connections, so its apps ask for their units again.
 */
export function registerUnits(
  app: FastifyInstance,
  db: Database,
  changed: (userId: string) => void,
  vaults: VaultEditor,
  events: ServerEvents,
  permissions: Permissions,
): void {
  const account = signedIn(db);

  app.get<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/units",
    { schema: { params: workspaceParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      if ((await membership(db, accountOf(request).id, workspace)) === undefined) {
        return fail(reply, 404, noWorkspace);
      }
      const { levels: found, units } = await accessible(
        db,
        permissions,
        accountOf(request).id,
        workspace,
      );
      return {
        units: [...found].map(([id, level]) => shown(id, units.get(id), level)),
      };
    },
  );

  app.post<{ Params: WorkspaceParams; Body: { readonly name: string } }>(
    "/api/workspaces/:workspace/teamspaces",
    { schema: { params: workspaceParams, body: nameBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const place = await placeOf(db, permissions, me, workspace);
      if (place === undefined) return fail(reply, 404, noWorkspace);
      if (place.settings.teamspaces !== "make") {
        return fail(reply, 403, "Your role in this workspace makes no teamspaces.");
      }
      if (place.encryption !== "none") {
        return fail(reply, 409, "An encrypted workspace has no teamspaces yet.");
      }
      const { name } = request.body;
      if (!isFolderName(name)) return fail(reply, 400, badName);
      const made = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          `INSERT INTO units (id, workspace_id, kind, name) VALUES ($3, $1, 'team', $2)
           ON CONFLICT DO NOTHING RETURNING id`,
          [workspace, name, randomUUID()],
        );
        if (rows.length === 0) return undefined;
        const id = readText(rows[0], "id");
        await tx.query(
          "INSERT INTO unit_grants (unit_id, user_id, level) VALUES ($1, $2, 'full')",
          [id, me],
        );
        await events.emit(
          tx,
          {
            action: "teamspace.created",
            actor: accountActor(me),
            workspace,
            target: { type: "unit", id, name },
          },
          originOf(request),
        );
        return id;
      });
      if (made === undefined) return fail(reply, 409, "A teamspace has that name already.");
      changed(me);
      return reply
        .code(201)
        .send({ id: made, kind: "team", name, level: "full", document: vaultDocument(made) });
    },
  );

  /** Tells every member of a workspace their access may have changed, as a page's restriction does. */
  async function everyone(workspace: string): Promise<void> {
    const { rows } = await db.query("SELECT user_id FROM memberships WHERE workspace_id = $1", [
      workspace,
    ]);
    for (const row of rows) changed(readText(row, "user_id"));
  }

  /** A unit the account has full access to, or the reply's refusal. */
  async function managed(userId: string, workspace: string, unit: string) {
    const { levels: found, units } = await accessible(db, permissions, userId, workspace);
    const level = found.get(unit);
    const kept = units.get(unit);
    if (level === undefined || kept === undefined) return [404, noUnit] as const;
    if (level !== "full") return [403, "Only those with full access change it."] as const;
    return kept;
  }

  app.patch<{ Params: UnitParams; Body: { readonly name: string } }>(
    "/api/workspaces/:workspace/teamspaces/:unit",
    { schema: { params: unitParams, body: nameBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const unit = await managed(
        accountOf(request).id,
        workspace,
        request.params.unit.toLowerCase(),
      );
      if (!("id" in unit)) return fail(reply, unit[0], unit[1]);
      if (unit.kind !== "team") return fail(reply, 404, noUnit);
      const { name } = request.body;
      if (!isFolderName(name)) return fail(reply, 400, badName);
      const renamed = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          `UPDATE units SET name = $3 WHERE id = $1 AND workspace_id = $2
             AND NOT EXISTS (SELECT 1 FROM units WHERE workspace_id = $2 AND kind = 'team'
                               AND lower(name) = lower($3) AND id <> $1)
           RETURNING id`,
          [unit.id, workspace, name],
        );
        if (rows.length === 0) return false;
        await events.emit(
          tx,
          {
            action: "teamspace.changed",
            actor: accountActor(accountOf(request).id),
            workspace,
            target: { type: "unit", id: unit.id, name },
            details: { from: unit.name, to: name },
          },
          originOf(request),
        );
        return true;
      });
      if (!renamed) return fail(reply, 409, "A teamspace has that name already.");
      // Its folder takes the new name in its list, so no app finds its notes
      // outside it and puts them elsewhere.
      if (unit.name !== null && unit.name !== name) {
        await vaults.rename(workspace, unit.id, `${unit.name}/`, `${name}/`);
      }
      return { id: unit.id, name };
    },
  );

  app.delete<{ Params: UnitParams }>(
    "/api/workspaces/:workspace/teamspaces/:unit",
    { schema: { params: unitParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const unit = await managed(
        accountOf(request).id,
        workspace,
        request.params.unit.toLowerCase(),
      );
      if (!("id" in unit)) return fail(reply, unit[0], unit[1]);
      if (unit.kind !== "team") return fail(reply, 404, noUnit);
      // Those its groups' grants reach lose it too (ADR 0089).
      const grantees = await groupGrantees(db, [unit.id]);
      const { rows: people } = await db.query(
        "SELECT user_id FROM unit_grants WHERE unit_id = $1",
        [unit.id],
      );
      // Its notes would fall to General, where everyone sees them: move or delete them first.
      const rows = await db.transaction(async (tx) => {
        const removed = await tx.query(
          `DELETE FROM units WHERE id = $1
             AND NOT EXISTS (SELECT 1 FROM note_units WHERE unit_id = $1)
           RETURNING id`,
          [unit.id],
        );
        if (removed.rows.length > 0) {
          await events.emit(
            tx,
            {
              action: "teamspace.deleted",
              actor: accountActor(accountOf(request).id),
              workspace,
              target: { type: "unit", id: unit.id, name: unit.name },
            },
            originOf(request),
          );
        }
        return removed.rows;
      });
      if (rows.length === 0) {
        return fail(reply, 409, "The teamspace still has notes: move or delete them first.");
      }
      for (const person of people) changed(readText(person, "user_id"));
      for (const person of grantees) changed(person);
      return reply.code(204).send();
    },
  );

  app.put<{ Params: GrantParams; Body: { readonly level: Level } }>(
    "/api/workspaces/:workspace/units/:unit/grants/:user",
    { schema: { params: grantParams, body: levelBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const user = request.params.user.toLowerCase();
      const unit = await managed(
        accountOf(request).id,
        workspace,
        request.params.unit.toLowerCase(),
      );
      if (!("id" in unit)) return fail(reply, unit[0], unit[1]);
      if (unit.kind === "private")
        return fail(reply, 400, "A private space is its member's alone.");
      const them = await placeOf(db, permissions, user, workspace);
      if (them === undefined) return fail(reply, 404, "This workspace has no such member.");
      if (unit.kind === "team" && them.settings.teamspaces === "none") {
        return fail(reply, 400, "Their role in this workspace joins no teamspaces.");
      }
      // While the workspace has domains, a grant goes only to an address at them (ADR 0089).
      if (!them.atDomains) {
        const domains = (await permissions.domainsOf(db, workspace)) ?? [];
        await events.attempt(
          db,
          {
            action: "grant.set",
            outcome: "failure",
            reason: "outside_domains",
            actor: accountActor(accountOf(request).id),
            workspace,
            target: { type: "account", id: user },
            details: { unit: unit.id, kind: unit.kind, to: request.body.level },
          },
          originOf(request),
          request.log,
        );
        return fail(reply, 403, outsideDomains(domains));
      }
      await db.transaction(async (tx) => {
        const before = await tx.query(
          "SELECT level FROM unit_grants WHERE unit_id = $1 AND user_id = $2 FOR UPDATE",
          [unit.id, user],
        );
        const from = before.rows.length === 0 ? null : readText(before.rows[0], "level");
        await tx.query(
          `INSERT INTO unit_grants (unit_id, user_id, level) VALUES ($1, $2, $3)
           ON CONFLICT (unit_id, user_id) DO UPDATE SET level = excluded.level`,
          [unit.id, user, request.body.level],
        );
        if (from === request.body.level) return;
        await events.emit(
          tx,
          {
            action: "grant.set",
            actor: accountActor(accountOf(request).id),
            workspace,
            target: { type: "account", id: user },
            details: { unit: unit.id, kind: unit.kind, from, to: request.body.level },
          },
          originOf(request),
        );
      });
      changed(user);
      return { user, level: request.body.level };
    },
  );

  app.delete<{ Params: GrantParams }>(
    "/api/workspaces/:workspace/units/:unit/grants/:user",
    { schema: { params: grantParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const user = request.params.user.toLowerCase();
      const unit = await managed(
        accountOf(request).id,
        workspace,
        request.params.unit.toLowerCase(),
      );
      if (!("id" in unit)) return fail(reply, unit[0], unit[1]);
      const outcome = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          "SELECT user_id, level FROM unit_grants WHERE unit_id = $1 FOR UPDATE",
          [unit.id],
        );
        const theirs = rows.find((row) => readText(row, "user_id") === user);
        if (theirs === undefined)
          return [404, "This person has no access of their own here."] as const;
        const full = rows.filter((row) => row.level === "full").length;
        // A teamspace, or a restricted page, keeps someone who can manage it.
        if ((unit.kind === "team" || unit.restricted) && theirs.level === "full" && full === 1) {
          return [409, "It keeps someone with full access."] as const;
        }
        await tx.query("DELETE FROM unit_grants WHERE unit_id = $1 AND user_id = $2", [
          unit.id,
          user,
        ]);
        await events.emit(
          tx,
          {
            action: "grant.removed",
            actor: accountActor(accountOf(request).id),
            workspace,
            target: { type: "account", id: user },
            details: { unit: unit.id, kind: unit.kind, from: readText(theirs, "level") },
          },
          originOf(request),
        );
        return undefined;
      });
      if (outcome !== undefined) return fail(reply, outcome[0], outcome[1]);
      changed(user);
      return reply.code(204).send();
    },
  );

  // Who opens a unit by a grant of their own, for anyone who opens it; and
  // for those with full access, the invitations to it still waiting.
  app.get<{ Params: UnitParams }>(
    "/api/workspaces/:workspace/units/:unit/grants",
    { schema: { params: unitParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const id = request.params.unit.toLowerCase();
      const { levels: found, units } = await accessible(
        db,
        permissions,
        accountOf(request).id,
        workspace,
      );
      const unit = units.get(id);
      const level = found.get(id);
      if (unit === undefined || level === undefined) return fail(reply, 404, noUnit);
      const { rows } = await db.query(
        `SELECT u.id, u.name, u.email, g.level
           FROM unit_grants g JOIN users u ON u.id = g.user_id
          WHERE g.unit_id = $1
          ORDER BY lower(u.name), lower(u.email)`,
        [id],
      );
      const waiting =
        level === "full"
          ? (
              await db.query(
                `SELECT id, email, level, expires_at FROM invitations
                  WHERE unit_id = $1 AND accepted_at IS NULL AND expires_at > now()
                  ORDER BY created_at`,
                [id],
              )
            ).rows
          : [];
      return {
        kind: unit.kind,
        restricted: unit.restricted,
        grants: rows.map((row) => ({
          user: readText(row, "id"),
          name: readText(row, "name"),
          email: readText(row, "email"),
          level: readText(row, "level"),
        })),
        invitations: waiting.map((row) => ({
          id: readText(row, "id"),
          email: readTextOrNull(row, "email"),
          level: readText(row, "level"),
          expiresAt: readTime(row, "expires_at").toISOString(),
        })),
      };
    },
  );

  // Shares a page on its own: it and its subtree become a unit, which keeps
  // the people of the unit it sits in unless restricted.
  app.post<{
    Params: WorkspaceParams;
    Body: { readonly note: string; readonly restricted?: boolean };
  }>(
    "/api/workspaces/:workspace/pages",
    { schema: { params: workspaceParams, body: pageBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const place = await membership(db, me, workspace);
      if (place === undefined) return fail(reply, 404, noWorkspace);
      if (place.encryption !== "none") {
        return fail(reply, 409, "An encrypted workspace shares no pages on their own yet.");
      }
      const note = request.body.note.toLowerCase();
      const restricted = request.body.restricted ?? false;
      const parent = await unitOfDocument(db, workspace, note);
      const { levels: found } = await accessible(db, permissions, me, workspace);
      if (found.get(parent) !== "full") {
        return fail(reply, 403, "Sharing a page takes full access to where it is.");
      }
      const id = randomUUID();
      const made = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          `INSERT INTO units (id, workspace_id, kind, root_note, parent_id, restricted)
           VALUES ($1, $2, 'page', $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`,
          [id, workspace, note, parent === general ? null : parent, restricted],
        );
        if (rows.length === 0) return false;
        await tx.query(
          "INSERT INTO unit_grants (unit_id, user_id, level) VALUES ($1, $2, 'full')",
          [id, me],
        );
        await tx.query(
          `INSERT INTO note_units (workspace_id, note, unit_id) VALUES ($1, $2, $3)
           ON CONFLICT (workspace_id, note) DO UPDATE SET unit_id = excluded.unit_id`,
          [workspace, note, id],
        );
        await events.emit(
          tx,
          {
            action: "page.shared",
            actor: accountActor(me),
            workspace,
            target: { type: "note", id: note },
            details: { unit: id, restricted },
          },
          originOf(request),
        );
        return true;
      });
      if (!made) return fail(reply, 409, "This page is shared on its own already.");
      await everyone(workspace);
      return reply.code(201).send({
        id,
        kind: "page",
        rootNote: note,
        restricted,
        level: "full",
        document: vaultDocument(id),
      });
    },
  );

  app.patch<{ Params: UnitParams; Body: { readonly restricted: boolean } }>(
    "/api/workspaces/:workspace/pages/:unit",
    { schema: { params: unitParams, body: restrictedBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const unit = await managed(
        accountOf(request).id,
        workspace,
        request.params.unit.toLowerCase(),
      );
      if (!("id" in unit)) return fail(reply, unit[0], unit[1]);
      if (unit.kind !== "page") return fail(reply, 404, noUnit);
      await db.transaction(async (tx) => {
        await tx.query("UPDATE units SET restricted = $2 WHERE id = $1", [
          unit.id,
          request.body.restricted,
        ]);
        if (unit.restricted === request.body.restricted) return;
        await events.emit(
          tx,
          {
            action: "page.changed",
            actor: accountActor(accountOf(request).id),
            workspace,
            target: { type: "note", id: unit.rootNote ?? unit.id },
            details: { unit: unit.id, restricted: request.body.restricted },
          },
          originOf(request),
        );
      });
      await everyone(workspace);
      return { id: unit.id, restricted: request.body.restricted };
    },
  );

  // Stops sharing a page on its own: its notes, and the pages shared inside
  // it, go back to the unit it sits in.
  app.delete<{ Params: UnitParams }>(
    "/api/workspaces/:workspace/pages/:unit",
    { schema: { params: unitParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const id = request.params.unit.toLowerCase();
      // Held from its list's move to its drop, on every node: a note moved
      // into it meanwhile, as an app does that hears of the list while the
      // unit is still there, would be listed nowhere once it goes. Such a
      // move waits, and is refused once the unit is gone (#179).
      const refused = await db.lock(unitLock(id), async () => {
        const unit = await managed(me, workspace, id);
        if (!("id" in unit)) return unit;
        if (unit.kind !== "page") return [404, noUnit] as const;
        const { levels: found } = await accessible(db, permissions, me, workspace);
        if (!writesAt(found.get(unit.parentId ?? general))) {
          return [403, "Its notes go back where it sits, which takes edit access there."] as const;
        }
        // Its list joins the one where it sits first, so no app, once it no
        // longer opens the page's, takes its notes for removed.
        await vaults.merge(workspace, unit.id, unit.parentId ?? general);
        await db.transaction(async (tx) => {
          if (unit.parentId === null) {
            await tx.query("DELETE FROM note_units WHERE unit_id = $1", [unit.id]);
          } else {
            await tx.query("UPDATE note_units SET unit_id = $2 WHERE unit_id = $1", [
              unit.id,
              unit.parentId,
            ]);
          }
          await tx.query("UPDATE units SET parent_id = $2 WHERE parent_id = $1", [
            unit.id,
            unit.parentId,
          ]);
          await tx.query("DELETE FROM units WHERE id = $1", [unit.id]);
          await events.emit(
            tx,
            {
              action: "page.unshared",
              actor: accountActor(me),
              workspace,
              target: { type: "note", id: unit.rootNote ?? unit.id },
              details: { unit: unit.id },
            },
            originOf(request),
          );
        });
        return undefined;
      });
      if (refused !== undefined) return fail(reply, refused[0], refused[1]);
      await everyone(workspace);
      return reply.code(204).send();
    },
  );

  app.put<{ Params: WorkspaceParams }>(
    "/api/workspaces/:workspace/private",
    { schema: { params: workspaceParams }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const me = accountOf(request).id;
      const place = await placeOf(db, permissions, me, workspace);
      if (place === undefined) return fail(reply, 404, noWorkspace);
      if (!place.settings.privateSpace)
        return fail(reply, 403, "Your role in this workspace has no private space.");
      if (place.encryption !== "none") {
        return fail(reply, 409, "An encrypted workspace has no private spaces yet.");
      }
      const id = await db.transaction(async (tx) => {
        const made = await tx.query(
          `INSERT INTO units (id, workspace_id, kind, owner_id)
           VALUES ($3, $1, 'private', $2) ON CONFLICT DO NOTHING RETURNING id`,
          [workspace, me, randomUUID()],
        );
        const { rows } = await tx.query(
          "SELECT id FROM units WHERE workspace_id = $1 AND kind = 'private' AND owner_id = $2",
          [workspace, me],
        );
        const unit = readText(rows[0], "id");
        if (made.rows.length > 0) {
          await events.emit(
            tx,
            {
              action: "private_space.created",
              actor: accountActor(me),
              workspace,
              target: { type: "unit", id: unit, name: "Private" },
            },
            originOf(request),
          );
        }
        return unit;
      });
      changed(me);
      return { id, kind: "private", folder: "Private", level: "full", document: vaultDocument(id) };
    },
  );

  app.put<{ Params: NoteParams; Body: { readonly unit: string } }>(
    "/api/workspaces/:workspace/notes/:note/unit",
    { schema: { params: noteParams, body: placeBody }, preHandler: account },
    async (request, reply) => {
      const workspace = request.params.workspace.toLowerCase();
      const note = request.params.note.toLowerCase();
      const target = request.body.unit.toLowerCase();
      const move = async () => {
        const { levels: found } = await accessible(
          db,
          permissions,
          accountOf(request).id,
          workspace,
        );
        if (found.size === 0) return fail(reply, 404, noWorkspace);
        const current = await unitOfDocument(db, workspace, note);
        // A note the server has neither placed nor stored is new, as a guest's
        // page made inside a page shared with them: it leaves nothing.
        const { rows: stored } = await db.query(
          "SELECT 1 FROM documents WHERE workspace_id = $1 AND name = $2",
          [workspace, note],
        );
        const leaves = current !== general || stored.length > 0;
        // Leaving one unit and entering another both change notes.
        if ((leaves && !writesAt(found.get(current))) || !writesAt(found.get(target))) {
          return fail(reply, 403, noMove);
        }
        const moved = await db.transaction(async (tx) => {
          if (target === general) {
            await tx.query("DELETE FROM note_units WHERE workspace_id = $1 AND note = $2", [
              workspace,
              note,
            ]);
          } else {
            // Still there, and kept until this commits: a unit dropped since
            // it was read takes no note.
            const { rows: there } = await tx.query(
              "SELECT 1 FROM units WHERE id = $1 AND workspace_id = $2 FOR KEY SHARE",
              [target, workspace],
            );
            if (there.length === 0) return false;
            await tx.query(
              `INSERT INTO note_units (workspace_id, note, unit_id) VALUES ($1, $2, $3)
               ON CONFLICT (workspace_id, note) DO UPDATE SET unit_id = excluded.unit_id`,
              [workspace, note, target],
            );
          }
          // Who may open it changes with where it is.
          if (current === target) return true;
          await events.emit(
            tx,
            {
              action: "note.unit_changed",
              actor: accountActor(accountOf(request).id),
              workspace,
              target: { type: "note", id: note },
              details: { from: current, to: target },
            },
            originOf(request),
          );
          return true;
        });
        if (!moved) return fail(reply, 403, noMove);
        return { note, unit: target };
      };
      // A move into a page's unit waits while the page stops being shared on
      // its own, and is checked once it has: an app that heard of the page's
      // list in between asks to move its notes back into its unit (#179).
      return target === general ? move() : db.lock(unitLock(target), move);
    },
  );
}

/**
 * The lock a page's unit holds while it is dropped, and a note's move into
 * a unit or its making there takes.
 */
export function unitLock(unit: string): string {
  return `unit.${unit}`;
}
