// Webhooks' outbox (ADR 0060): the notes made, changed and removed in a
// workspace with a webhook, found as their documents are stored, in the
// same transaction, so a change is never told for a store that rolled
// back, nor lost by a crash after one. A burst of changes to one note is
// one row, told 30 seconds after its last store and at most five minutes
// after its first. When it is due, it becomes an event for each webhook
// that listens to it, whose folder holds the note, and whose maker opens
// the note's unit then: the note's ID, path and title, never its text. A
// webhook of Slack's format gets the same as a line of text, as Slack's and
// Mattermost's incoming webhooks read it (ADR 0090).
import { randomUUID } from "node:crypto";
import { type Database, type Queryable, readText, readTime } from "./db.ts";
import { titleOf } from "./search.ts";
import { type Level, accessible, general, unitOfDocument } from "./units.ts";
import type { Permissions } from "./places.ts";

export type ChangeKind = "created" | "updated" | "deleted";

export const eventTypes = ["note.created", "note.updated", "note.deleted"] as const;
export type EventType = (typeof eventTypes)[number];

/** What a webhook sends: Nether's signed JSON, or Slack's `{"text"}`, unsigned. */
export const webhookFormats = ["standard", "slack"] as const;
export type WebhookFormat = (typeof webhookFormats)[number];

/**
 * A folder a webhook tells of, read: a vault's path, with `/` between its
 * folders and none around it; empty for every note; undefined when it is
 * no folder's path.
 */
export function readFolder(value: string): string | undefined {
  const folder = value.trim().replace(/^\/+|\/+$/g, "");
  if (folder === "") return "";
  if (folder.length > 500 || folder.includes("\\")) return undefined;
  const parts = folder.split("/");
  return parts.every((part) => part.trim() !== "" && part !== "." && part !== "..")
    ? folder
    : undefined;
}

/** Whether a note's path is in a webhook's folder; every note is, for a webhook with none. */
export function inFolder(path: string, folder: string): boolean {
  return folder === "" || path.startsWith(`${folder}/`);
}

/** Text as Slack's `text` holds it: its `&`, `<` and `>` escaped, as Slack asks. */
export function slackEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const slackDone: Readonly<Record<ChangeKind, string>> = {
  created: "was made",
  updated: "was changed",
  deleted: "was removed",
};

/**
 * A change, as a Slack webhook posts it: "Launch plan was changed, in
 * Projects, in Acme", its title, its folder and its workspace, and a link
 * to the server's web app where there is one; never the note's text.
 */
export function slackText(
  kind: ChangeKind,
  path: string,
  workspace: string,
  publicUrl: string | null,
): string {
  const slash = path.lastIndexOf("/");
  const where =
    slash < 0 ? "" : `, ${kind === "deleted" ? "from" : "in"} ${slackEscape(path.slice(0, slash))}`;
  const open = publicUrl === null || kind === "deleted" ? "" : ` <${publicUrl}/|Open Nether>`;
  return `*${slackEscape(titleOf(path))}* ${slackDone[kind]}${where}, in ${slackEscape(workspace)}.${open}`;
}

/** A test, as a Slack webhook posts it. */
export function slackTestText(workspace: string): string {
  return `This is a test from Nether, for ${slackEscape(workspace)}'s notes.`;
}

/** How long a note's change waits after its last store, and at most after its first. */
const quiet = "30 seconds";
const longest = "5 minutes";

/** Whether a workspace has a webhook that is on, so its stores are watched. */
export async function hasWebhooks(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query(
    "SELECT 1 FROM webhooks WHERE workspace_id = $1 AND enabled LIMIT 1",
    [workspaceId],
  );
  return rows.length > 0;
}

/**
 * What one note's changes come to, the one waiting and the next: made then
 * changed is made; changed then removed is removed; made then removed is
 * nothing (null); removed then made, as a note restored, is changed.
 */
export function fold(waiting: ChangeKind | undefined, next: ChangeKind): ChangeKind | null {
  if (waiting === undefined) return next;
  if (waiting === "created") return next === "deleted" ? null : "created";
  if (waiting === "updated") return next === "deleted" ? "deleted" : "updated";
  return next === "created" ? "updated" : "deleted";
}

function isKind(value: unknown): value is ChangeKind {
  return value === "created" || value === "updated" || value === "deleted";
}

/** Keeps a note's change in the outbox, folded into the one waiting, if any. */
async function keep(
  tx: Queryable,
  workspaceId: string,
  note: string,
  kind: ChangeKind,
  path: string,
): Promise<void> {
  const { rows } = await tx.query(
    "SELECT kind FROM webhook_changes WHERE workspace_id = $1 AND note = $2 FOR UPDATE",
    [workspaceId, note],
  );
  const waiting = rows[0]?.kind;
  const folded = fold(isKind(waiting) ? waiting : undefined, kind);
  if (folded === null) {
    await tx.query("DELETE FROM webhook_changes WHERE workspace_id = $1 AND note = $2", [
      workspaceId,
      note,
    ]);
    return;
  }
  await tx.query(
    `INSERT INTO webhook_changes (workspace_id, note, kind, path, first_at, last_at, due_at)
     VALUES ($1, $2, $3, $4, now(), now(), now() + interval '${quiet}')
     ON CONFLICT (workspace_id, note) DO UPDATE SET
       kind = excluded.kind,
       path = CASE WHEN excluded.path <> '' THEN excluded.path ELSE webhook_changes.path END,
       last_at = now(),
       due_at = LEAST(now() + interval '${quiet}', webhook_changes.first_at + interval '${longest}')`,
    [workspaceId, note, folded, path],
  );
}

/**
 * Keeps the changes a unit's vault document makes as it is stored, before
 * the search index takes its paths: a note listed that had no path is
 * made, one moved is changed, and one gone from the unit the server's
 * record puts it in is removed. A note the record puts in another unit
 * is that unit's to tell, so a note moving between units is changed, not
 * removed and made.
 */
export async function keepListChanges(
  tx: Queryable,
  workspaceId: string,
  unit: string,
  listed: ReadonlyMap<string, string>,
  listedBefore: ReadonlyMap<string, string>,
): Promise<void> {
  const now = new Map([...listed].map(([id, path]) => [id.toLowerCase(), path]));
  const was = new Map([...listedBefore].map(([id, path]) => [id.toLowerCase(), path]));
  const touched = [
    ...[...now].filter(([id, path]) => was.get(id) !== path).map(([id]) => id),
    ...[...was.keys()].filter((id) => !now.has(id)),
  ];
  if (touched.length === 0) return;
  const { rows } = await tx.query(
    `SELECT n.id, COALESCE(s.path, '') AS path, COALESCE(u.unit_id::text, $3) AS unit
       FROM unnest($2::text[]) AS n(id)
       LEFT JOIN note_search s ON s.workspace_id = $1 AND s.note = n.id
       LEFT JOIN note_units u ON u.workspace_id = $1 AND u.note = n.id`,
    [workspaceId, touched, general],
  );
  for (const row of rows) {
    const id = readText(row, "id");
    if (readText(row, "unit") !== unit) continue;
    const path = now.get(id);
    if (path === undefined) {
      await keep(tx, workspaceId, id, "deleted", was.get(id) ?? "");
    } else {
      await keep(tx, workspaceId, id, readText(row, "path") === "" ? "created" : "updated", path);
    }
  }
}

/**
 * Keeps a note's change as its document is stored, when its state is not
 * the one stored, and only for a note a vault document lists: a note not
 * listed yet is made when it is.
 */
export async function keepNoteChange(
  tx: Queryable,
  workspaceId: string,
  note: string,
  state: Uint8Array,
): Promise<void> {
  const { rows } = await tx.query(
    `SELECT s.path, d.state IS DISTINCT FROM $3::bytea AS changed
       FROM note_search s
       LEFT JOIN documents d ON d.workspace_id = s.workspace_id AND d.name = s.note
      WHERE s.workspace_id = $1 AND s.note = $2 AND s.path <> ''`,
    [workspaceId, note, state],
  );
  const row = rows[0];
  if (row?.changed !== true) return;
  await keep(tx, workspaceId, note, "updated", readText(row, "path"));
}

interface Hook {
  readonly id: string;
  readonly maker: string;
  readonly events: readonly string[];
  readonly format: WebhookFormat;
  readonly folder: string;
}

/**
 * Turns the changes that are due into events, one for each webhook that
 * listens to their type, whose folder holds the note, and whose maker
 * opens the note's unit now, read with the note's path and title as they
 * are now. Every node may run it: each claims its changes with SKIP
 * LOCKED, and sends none twice. `publicUrl` is linked to from a Slack
 * webhook's text.
 */
export async function fanOut(
  db: Database,
  permissions: Permissions,
  limit = 200,
  publicUrl: string | null = null,
): Promise<number> {
  return db.transaction(async (tx) => {
    const { rows: due } = await tx.query(
      `DELETE FROM webhook_changes WHERE (workspace_id, note) IN (
         SELECT workspace_id, note FROM webhook_changes WHERE due_at <= now()
          ORDER BY due_at LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING workspace_id, note, kind, path, last_at`,
      [limit],
    );
    const hooks = new Map<string, Hook[]>();
    const names = new Map<string, string>();
    const levels = new Map<string, ReadonlyMap<string, Level>>();
    for (const change of due) {
      const workspace = readText(change, "workspace_id");
      const note = readText(change, "note");
      const kind = readText(change, "kind");
      const type = `note.${kind}`;
      if (!hooks.has(workspace)) {
        const { rows } = await tx.query(
          `SELECT id, maker_id, events, format, folder FROM webhooks
            WHERE workspace_id = $1 AND enabled`,
          [workspace],
        );
        hooks.set(
          workspace,
          rows.map((row) => ({
            id: readText(row, "id"),
            maker: readText(row, "maker_id"),
            events: Array.isArray(row.events) ? (row.events as string[]) : [],
            format: readText(row, "format") === "slack" ? "slack" : "standard",
            folder: readText(row, "folder"),
          })),
        );
      }
      const listening = (hooks.get(workspace) ?? []).filter((hook) => hook.events.includes(type));
      if (listening.length === 0) continue;
      let path = readText(change, "path");
      if (kind !== "deleted") {
        // Where it is now; one no list names any more is not told of.
        const { rows } = await tx.query(
          "SELECT path FROM note_search WHERE workspace_id = $1 AND note = $2",
          [workspace, note],
        );
        path = rows[0] === undefined ? "" : readText(rows[0], "path");
        if (path === "") continue;
      }
      // A deletion is told by the folder it was last in.
      const told = listening.filter((hook) => inFolder(path, hook.folder));
      if (told.length === 0) continue;
      const unit = await unitOfDocument(tx, workspace, note);
      const body = JSON.stringify({
        type,
        timestamp: readTime(change, "last_at").toISOString(),
        data: { workspace, note, path, title: titleOf(path) },
      });
      let slack: string | undefined;
      if (told.some((hook) => hook.format === "slack")) {
        if (!names.has(workspace)) {
          const { rows } = await tx.query("SELECT name FROM workspaces WHERE id = $1", [workspace]);
          names.set(workspace, rows[0] === undefined ? "" : readText(rows[0], "name"));
        }
        slack = JSON.stringify({
          text: slackText(
            isKind(kind) ? kind : "updated",
            path,
            names.get(workspace) ?? "",
            publicUrl,
          ),
        });
      }
      for (const hook of told) {
        const key = `${workspace}/${hook.maker}`;
        let opens = levels.get(key);
        if (opens === undefined) {
          opens = (await accessible(tx, permissions, hook.maker, workspace)).levels;
          levels.set(key, opens);
        }
        if (!opens.has(unit)) continue;
        await tx.query(
          `INSERT INTO webhook_deliveries (id, webhook_id, type, body, status, next_at)
           VALUES ($1, $2, $3, $4, 'waiting', now())`,
          [randomUUID(), hook.id, type, hook.format === "slack" ? (slack ?? body) : body],
        );
      }
    }
    return due.length;
  });
}
