// What the Google Drive plugin reads of Drive (ADR 0090): the file a link
// to docs.google.com or drive.google.com names, by `files.get`; a Doc as
// Markdown and a Sheet's first sheet as CSV, by `files.export`; and any
// other file's bytes, by `files.get` with `alt=media`. Each through the
// app, with the person's Google Drive connections, tried in turn until one
// may read the file. Nether only reads.
import type { Connection, HttpResponse, PluginContext } from "@nether/plugin-api";

/** What the plugin reaches: its connections and requests through the app. */
export type Reach = Pick<PluginContext, "connections" | "http">;

export const driveWords = {
  notFound: "None of your Google Drive connections may read this file.",
  refused: "Google refused the connection's token.",
  answered: "Google Drive answered {status}.",
  notJson: "Google Drive's answer does not read.",
  tooLarge: "The file is larger than 20 MB, which Nether copies at most.",
  noConnection: "No Google Drive connection is added. Add one in Settings, Connections.",
} as const;

export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** The most a file copied into the vault may be, as the app's requests and writes allow. */
export const copyLimit = 20 * 1024 * 1024;

const idPattern = /^[A-Za-z0-9_-]{10,}$/;

/**
 * The file a link names: `docs.google.com/<kind>/d/<id>`, with or without
 * an account's `/u/0`, or `drive.google.com/file/d/<id>`,
 * `/drive/folders/<id>` and `/open?id=<id>`.
 */
export function readLink(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:") return undefined;
  const host = parsed.host.toLowerCase();
  const parts = parsed.pathname.split("/").filter((part) => part !== "");
  let id: string | undefined;
  if (host === "docs.google.com" || host === "drive.google.com") {
    const at = parts.indexOf("d");
    if (at > 0) id = parts[at + 1];
  }
  if (id === undefined && host === "drive.google.com") {
    const folder = parts.indexOf("folders");
    if (folder >= 0) id = parts[folder + 1];
    else if (parts[0] === "open" || parts[0] === "uc") id = parsed.searchParams.get("id") ?? "";
  }
  return id !== undefined && idPattern.test(id) ? id : undefined;
}

/** What the plugin shows of a file. */
export interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  /** Who owns it, by name; empty for a shared drive's. */
  readonly owner: string;
  /** When it last changed, as an ISO date. */
  readonly modified: string;
  /** Its size in bytes, for a file that is not one of Google's own; none for those. */
  readonly size?: number;
}

/** The fields `files.get` is asked for. */
export const fileFields = "id,name,mimeType,modifiedTime,size,owners(displayName,emailAddress)";

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A file as Drive's API gives it; none when it does not read. */
export function readFile(value: unknown): DriveFile | undefined {
  const file = record(value);
  const id = text(file.id);
  const name = text(file.name);
  const mimeType = text(file.mimeType);
  if (id === "" || name === "" || mimeType === "") return undefined;
  const owners = Array.isArray(file.owners) ? file.owners.map(record) : [];
  const owner = owners
    .map((each) => text(each.displayName) || text(each.emailAddress))
    .filter((each) => each !== "")
    .join(", ");
  const size = Number(text(file.size));
  return {
    id,
    name,
    mimeType,
    owner,
    modified: text(file.modifiedTime),
    ...(text(file.size) !== "" && Number.isFinite(size) ? { size } : {}),
  };
}

/** Google's own kinds of file, which Drive exports rather than gives. */
export const googleKinds = {
  document: "application/vnd.google-apps.document",
  spreadsheet: "application/vnd.google-apps.spreadsheet",
  folder: "application/vnd.google-apps.folder",
} as const;

/** Whether a file is one of Google's own, as a Doc or a folder, with no bytes of its own. */
export function isGoogleKind(file: DriveFile): boolean {
  return file.mimeType.startsWith("application/vnd.google-apps.");
}

/** Why an answer is no success, in the plugin's words; none for a success. */
function problemOf(answer: HttpResponse): Error | undefined {
  if (answer.status >= 200 && answer.status < 300) return undefined;
  if (answer.status === 404 || answer.status === 403) return new Error(driveWords.notFound);
  if (answer.status === 401) return new Error(driveWords.refused);
  return new Error(fill(driveWords.answered, { status: String(answer.status) }));
}

/** The person's Google Drive connections. */
export async function driveConnections(reach: Reach): Promise<Connection[]> {
  return (await reach.connections.list()).filter((each) => each.service === "google-drive");
}

/**
 * The file a link names, with the first connection that may read it; none
 * when no connection is added. Each connection is tried in turn while
 * Google says it may not read the file.
 */
export async function fetchFile(
  reach: Reach,
  id: string,
): Promise<{ readonly file: DriveFile; readonly connection: Connection } | undefined> {
  const connections = await driveConnections(reach);
  if (connections.length === 0) return undefined;
  let last: Error | undefined;
  for (const connection of connections) {
    const answer = await reach.http.fetch({
      connection: connection.id,
      url: `files/${encodeURIComponent(id)}?fields=${encodeURIComponent(fileFields)}&supportsAllDrives=true`,
      headers: { accept: "application/json" },
    });
    last = problemOf(answer);
    if (last !== undefined) {
      if (answer.status === 404 || answer.status === 403) continue;
      throw last;
    }
    let value: unknown;
    try {
      value = JSON.parse(answer.text ?? "");
    } catch {
      throw new Error(driveWords.notJson);
    }
    const file = readFile(value);
    if (file === undefined) throw new Error(driveWords.notJson);
    return { file, connection };
  }
  throw last ?? new Error(driveWords.notFound);
}

/** A Doc as Markdown, by `files.export`. */
export async function docMarkdown(
  reach: Reach,
  connection: Connection,
  file: DriveFile,
): Promise<string> {
  return exported(reach, connection, file, "text/markdown");
}

/** A Sheet's first sheet as CSV, which is what `files.export` gives of one. */
export async function sheetCsv(
  reach: Reach,
  connection: Connection,
  file: DriveFile,
): Promise<string> {
  return exported(reach, connection, file, "text/csv");
}

async function exported(
  reach: Reach,
  connection: Connection,
  file: DriveFile,
  type: string,
): Promise<string> {
  const answer = await reach.http.fetch({
    connection: connection.id,
    url: `files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(type)}`,
  });
  const problem = problemOf(answer);
  if (problem !== undefined) throw problem;
  return answer.text ?? "";
}

/** Any other file's bytes, up to 20 MB. */
export async function fileBytes(
  reach: Reach,
  connection: Connection,
  file: DriveFile,
): Promise<Uint8Array> {
  if (file.size !== undefined && file.size > copyLimit) throw new Error(driveWords.tooLarge);
  const answer = await reach.http.fetch({
    connection: connection.id,
    url: `files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
    as: "bytes",
  });
  const problem = problemOf(answer);
  if (problem !== undefined) throw problem;
  return answer.bytes ?? new Uint8Array();
}
