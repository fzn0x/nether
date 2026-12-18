// A Notion export, as Markdown and CSV. Notion wraps it in an
// `Export-<uuid>` folder, with an `index.html` of its pages beside them, names
// every page and folder with its 32-character ID, writes a page's subpages in a
// folder beside it, as Nether keeps them, and a database as a
// CSV table beside a folder of its rows, each row's page starting with its
// properties as `Key: Value` lines. Here the wrapper and its index stay
// behind, each name loses its ID, each page its title line, which its
// file's name holds, and each row its property lines, which become its
// frontmatter; links between pages become wiki links, and everything else
// in a page stays as Notion wrote it. A page and its folder, or a table and
// its folder of rows, go together by their ID rather than their names.
import type { JsonValue, PropertyEntry } from "@nether/core";
import type { Nodes, Root } from "mdast";
import { writeFrontmatter } from "../frontmatter.ts";
import { serializeMarkdown } from "../serialize.ts";
import { markdownToTree } from "../tree.ts";
import { parseCsv } from "./csv.ts";
import {
  type ImportPlan,
  type ImportSource,
  type PlannedFile,
  type PlannedNote,
  freeNames,
  safeName,
  within,
} from "./plan.ts";

const idAtEnd = /\s+[0-9a-f]{32}$/i;

/**
 * The folders Notion wraps an export in: `Export-<uuid>` in its ZIP, and
 * `Export-<uuid>-Part-1` or `<id>_Export-<uuid>` where a ZIP was unpacked.
 */
const wrapper =
  /^(?:[0-9a-f-]+_)?Export-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:-Part-\d+)?$/i;

/**
 * A file's path in the export, its names composed as Unicode's NFC, without
 * the folders Notion wraps it in; none for Notion's index of the export and
 * for the metadata macOS adds to a ZIP it makes.
 */
function inExport(path: string): string | undefined {
  const parts = path.normalize("NFC").split("/");
  let start = 0;
  while (start < parts.length - 1 && wrapper.test(parts[start] ?? "")) start++;
  const rest = parts.slice(start);
  if (rest[0] === "__MACOSX") return undefined;
  if (rest.length === 1 && /^index\.html$/i.test(rest[0] ?? "")) return undefined;
  return rest.join("/");
}

/** A name without its extension, and the extension, `.md`; a folder's name has none. */
function splitName(name: string, folder: boolean): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".");
  return folder || dot <= 0
    ? { stem: name, ext: "" }
    : { stem: name.slice(0, dot), ext: name.slice(dot) };
}

/** A name without Notion's ID, nor its extension unless it is a folder's: `Plan 0123…cdef.md` is `Plan`. */
export function notionStem(name: string, folder = false): string {
  return splitName(name, folder).stem.replace(/_all$/, "").replace(idAtEnd, "");
}

/** The ID a name without its extension ends with, in lowercase, if it has one. */
function idOf(stem: string): string | undefined {
  return /\s([0-9a-f]{32})$/i.exec(stem.replace(/_all$/, ""))?.[1]?.toLowerCase();
}

/** The one thing a set holds, if it holds one. */
function only<T>(set: ReadonlySet<T> | undefined): T | undefined {
  return set?.size === 1 ? [...set][0] : undefined;
}

/** Adds a value to the list a map keeps under a key. */
function listUnder<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

/**
 * Where each of an export's files goes, and the key that a page and its
 * folder of subpages, or a database's tables and its folder of rows, share:
 * their ID, or for a folder named without one, its name when a page or table
 * beside it has that name without an ID, else the ID of the one page or table
 * beside it with its name; for other names, the name. Every folder and file
 * is named without its ID, and two of the same name in a folder apart.
 */
function placesOf(
  paths: readonly string[],
  into: string,
): {
  place: (path: string) => string;
  keyOf: (path: string, folder?: boolean) => string;
} {
  const files = new Set(paths);
  // The IDs of each folder's pages and tables, by their names without the IDs,
  // and the names of those named without one.
  const ids = new Map<string, Map<string, Set<string>>>();
  const plain = new Set<string>();
  for (const path of paths) {
    const slash = path.lastIndexOf("/");
    const name = path.slice(slash + 1);
    const id = idOf(splitName(name, false).stem);
    const parent = slash === -1 ? "" : path.slice(0, slash);
    if (id === undefined) {
      if (/\.(md|csv)$/i.test(name)) plain.add(`${parent}/${notionStem(name).toLowerCase()}`);
      continue;
    }
    let byName = ids.get(parent);
    if (byName === undefined) {
      byName = new Map();
      ids.set(parent, byName);
    }
    const bare = notionStem(name).toLowerCase();
    const found = byName.get(bare) ?? new Set<string>();
    found.add(id);
    byName.set(bare, found);
  }
  const keyOf = (path: string, folder = !files.has(path)): string => {
    const slash = path.lastIndexOf("/");
    const parent = slash === -1 ? "" : path.slice(0, slash);
    const { stem } = splitName(path.slice(slash + 1), folder);
    const bare = `${parent}/${stem.toLowerCase()}`;
    const id =
      idOf(stem) ??
      (folder && !plain.has(bare) ? only(ids.get(parent)?.get(stem.toLowerCase())) : undefined);
    // Paths hold no empty names, so a key by ID, with its two slashes, is never one by name.
    return id === undefined
      ? `${parent}/${stem.replace(/_all$/, "").toLowerCase()}`
      : `${parent}//${id}`;
  };
  const folders = new Map<string, (name: string) => string>();
  const named = new Map<string, string>();
  const placed = new Map<string, string>();
  const place = (path: string): string => {
    const known = placed.get(path);
    if (known !== undefined) return known;
    const slash = path.lastIndexOf("/");
    const parent = slash === -1 ? "" : path.slice(0, slash);
    const name = path.slice(slash + 1);
    const parentPlace = parent === "" ? into : place(parent);
    const folder = !files.has(path);
    const { ext } = splitName(name, folder);
    const key = keyOf(path, folder);
    let given = named.get(key);
    if (given === undefined) {
      let free = folders.get(parentPlace);
      if (free === undefined) {
        free = freeNames();
        folders.set(parentPlace, free);
      }
      given = free(safeName(notionStem(name, folder)));
      named.set(key, given);
    }
    // A database's table is its note.
    const extension = /\.csv$/i.test(ext) ? ".md" : ext;
    const out = within(parentPlace, `${given}${extension}`);
    placed.set(path, out);
    return out;
  };
  return { place, keyOf };
}

const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const notionDate = /^([A-Za-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) ?(AM|PM))?$/;

/** A date as Notion writes it, `October 30, 2026` or `October 30, 2026 3:45 PM`, as rows write dates. */
export function readNotionDate(text: string): string | undefined {
  const match = notionDate.exec(text.trim());
  if (match === null) return undefined;
  const [, monthName = "", day = "", year = "", hour, minute, half] = match;
  const month = months.indexOf(monthName.toLowerCase()) + 1;
  if (month === 0 || Number(day) < 1 || Number(day) > 31) return undefined;
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${year}-${pad(month)}-${pad(Number(day))}`;
  if (hour === undefined || minute === undefined) return date;
  const hours = (Number(hour) % 12) + (half?.toUpperCase() === "PM" ? 12 : 0);
  return `${date}T${pad(hours)}:${minute}`;
}

type ColumnType = "number" | "date" | "checkbox" | "url" | "text";

function columnType(values: readonly string[]): ColumnType {
  const written = values.map((value) => value.trim()).filter((value) => value !== "");
  if (written.length === 0) return "text";
  if (written.every((value) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value))) return "number";
  if (written.every((value) => /^(yes|no)$/i.test(value))) return "checkbox";
  if (
    written.every(
      (value) => readNotionDate(value) !== undefined || /^\d{4}-\d{2}-\d{2}$/.test(value),
    )
  ) {
    return "date";
  }
  if (written.every((value) => /^https?:\/\/\S+$/i.test(value))) return "url";
  return "text";
}

function valueOf(text: string, type: ColumnType): JsonValue {
  const value = text.trim();
  switch (type) {
    case "number":
      return Number(value);
    case "checkbox":
      return /^yes$/i.test(value);
    case "date":
      return readNotionDate(value) ?? value;
    case "url":
      return value;
    case "text":
      return text;
  }
}

/** A database, as its table tells it. */
interface NotionDatabase {
  readonly keys: readonly string[];
  readonly types: readonly ColumnType[];
  readonly lines: readonly (readonly string[])[];
}

function readDatabase(text: string): NotionDatabase {
  const [header = [], ...lines] = parseCsv(text).filter((line) =>
    line.some((cell) => cell.trim() !== ""),
  );
  const keyName = freeNames();
  const keys = header.map((key, column) =>
    keyName(key.trim() === "" ? `Column ${String(column + 1)}` : key.trim()),
  );
  const types = keys.map((_, column) => columnType(lines.map((line) => line[column] ?? "")));
  return { keys, types, lines };
}

/** The text of a link's label, without its marks. */
function plainText(node: Nodes): string {
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node) return (node.children as readonly Nodes[]).map(plainText).join("");
  return "";
}

/** Whether a link's address is a path in the export rather than a web address or an anchor. */
function isLocal(url: string): boolean {
  return (
    url !== "" && !url.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith("//")
  );
}

/** A path from a folder, `..` and `.` taken, as a path in the export. */
function resolve(folder: string, relative: string): string {
  const parts = folder === "" ? [] : folder.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

/** A wiki link's alias as it can be written: no brackets, and a bar escaped in a table. */
function alias(text: string, inTable: boolean): string {
  const clean = text.replace(/[[\]]/g, " ").replace(/\s+/g, " ").trim();
  return inTable ? clean.replaceAll("|", "\\|") : clean.replaceAll("|", " ");
}

/**
 * A page's Markdown with its links to pages, databases and files of the
 * export written as wiki links to where they go; the rest as it was.
 */
function relink(
  markdown: string,
  folder: string,
  target: (path: string) => string | undefined,
  missed: (url: string) => void,
): string {
  const tree: Root = markdownToTree(markdown);
  const edits: { start: number; end: number; text: string }[] = [];
  const walk = (node: Nodes, inTable: boolean) => {
    if (node.type === "code" || node.type === "inlineCode" || node.type === "html") return;
    if ((node.type === "link" || node.type === "image") && isLocal(node.url)) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      let decoded: string;
      try {
        decoded = decodeURIComponent(node.url);
      } catch {
        decoded = node.url;
      }
      const [path = "", heading] = decoded.normalize("NFC").split("#");
      const goes = target(resolve(folder, path));
      if (goes === undefined) {
        missed(decoded);
      } else if (start !== undefined && end !== undefined) {
        const name = goes.replace(/\.md$/i, "");
        const label =
          node.type === "image" ? alias(node.alt ?? "", inTable) : alias(plainText(node), inTable);
        const bar = inTable ? "\\|" : "|";
        const part = heading === undefined || heading === "" ? "" : `#${heading}`;
        const shown =
          label === "" || label === name.slice(name.lastIndexOf("/") + 1) ? "" : `${bar}${label}`;
        edits.push({
          start,
          end,
          text: `${node.type === "image" ? "!" : ""}[[${name}${part}${shown}]]`,
        });
      }
      return;
    }
    if ("children" in node) {
      for (const child of node.children as readonly Nodes[]) {
        walk(child, inTable || node.type === "tableCell");
      }
    }
  };
  walk(tree, false);
  let out = markdown;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return out;
}

/** A note's text: its properties as frontmatter, then its body as it is. */
function noteText(properties: readonly PropertyEntry[], body: string): string {
  const yaml = properties.length === 0 ? undefined : writeFrontmatter(undefined, [], properties);
  return yaml === undefined ? body : `---\n${yaml.replace(/\n$/, "")}\n---\n${body}`;
}

/** Text as titles compare: composed, its spaces one, without case. */
function sameText(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

/** The column of a table that holds its rows' titles: the one most of them are in, else the first. */
function titleColumnOf(database: NotionDatabase, titles: readonly string[]): number {
  // An empty title would find every empty cell.
  const wanted = new Set(titles.map(sameText).filter((title) => title !== ""));
  let best = 0;
  let most = 0;
  database.keys.forEach((_, column) => {
    const count = database.lines.filter((line) => wanted.has(sameText(line[column] ?? ""))).length;
    if (count > most) {
      best = column;
      most = count;
    }
  });
  return best;
}

/** A page of the export, as it becomes a note. */
interface Page {
  readonly path: string;
  readonly title: string;
  body: string;
  readonly aliases: string[];
  readonly properties: PropertyEntry[];
  /** A row's values as its page writes them, by its database's keys. */
  readonly values: Map<string, string>;
}

/** Takes a row's property lines, at the top of its page, as its properties. */
function readRow(
  page: Page,
  database: NotionDatabase,
  columns: ReadonlyMap<string, number>,
  titleColumn: number,
): void {
  for (;;) {
    const line = /^([^:\r\n]+): ?([^\r\n]*)(?:\r?\n|$)/.exec(page.body);
    const column = line === null ? undefined : columns.get(line[1] ?? "");
    if (line === null || column === undefined || column === titleColumn) break;
    page.body = page.body.slice(line[0].length);
    const key = database.keys[column] ?? "";
    const value = line[2] ?? "";
    page.values.set(key, value.trim());
    if (value.trim() !== "") {
      page.properties.push({ key, value: valueOf(value, database.types[column] ?? "text") });
    }
  }
  page.body = page.body.replace(/^[ \t]*\r?\n/, "");
}

/**
 * The lines of a database's table that no row's page holds. A line is a
 * page's when their titles are the same, or else when the line's values are
 * the ones a page lists and no other line or page has them too: the title of
 * a row that mentions a date is `@Today` on its page and the date in the
 * table. The table's title then becomes the page's alias.
 */
function linesWithoutPages(
  database: NotionDatabase,
  titleColumn: number,
  rows: readonly Page[],
): (readonly string[])[] {
  const byTitle = new Map<string, Page[]>();
  for (const row of rows) listUnder(byTitle, sameText(row.title), row);
  // Each page is one line's: a page taken leaves its title's list.
  const left = database.lines.filter(
    (line) => byTitle.get(sameText(line[titleColumn] ?? ""))?.pop() === undefined,
  );
  const valuesOf = (cell: (key: string, column: number) => string) =>
    database.keys
      .map((key, column) => (column === titleColumn ? "" : cell(key, column).trim()))
      .join("\n");
  const lineValues = (line: readonly string[]) => valuesOf((_, column) => line[column] ?? "");
  const count = <T>(items: readonly T[], of: (item: T) => string) => {
    const counted = new Map<string, T[]>();
    for (const item of items) listUnder(counted, of(item), item);
    return counted;
  };
  const pagesBy = count([...byTitle.values()].flat(), (page) =>
    valuesOf((key) => page.values.get(key) ?? ""),
  );
  const linesBy = count(left, lineValues);
  return left.filter((line) => {
    const values = lineValues(line);
    const [page, ...more] = pagesBy.get(values) ?? [];
    if (values.trim() === "" || page === undefined || more.length > 0) return true;
    if (linesBy.get(values)?.length !== 1) return true;
    const title = (line[titleColumn] ?? "").trim();
    if (title !== "" && !page.aliases.includes(title)) page.aliases.push(title);
    return false;
  });
}

/** Plans a Notion export's import into the vault's folder `into`. */
export async function planNotion(source: ImportSource, into: string): Promise<ImportPlan> {
  // Each file by its path in the export, without the folders Notion wraps it in.
  const originals = new Map<string, string>();
  for (const file of source.files) {
    const path = inExport(file.path);
    if (path !== undefined && !originals.has(path)) originals.set(path, file.path);
  }
  const paths = [...originals.keys()];
  const read = (path: string) => source.readText(originals.get(path) ?? path);
  const has = new Set(paths);
  const { place, keyOf } = placesOf(paths, into);
  const warnings: string[] = [];
  let missedLinks = 0;

  // Each database by its key: its table with every property, the `_all` one when
  // Notion wrote both, and the columns of the view it was exported from.
  const tables = new Map<string, { all?: string; view?: string }>();
  for (const path of paths) {
    if (!/\.csv$/i.test(path)) continue;
    const key = keyOf(path);
    const table = tables.get(key) ?? {};
    tables.set(key, /_all\.csv$/i.test(path) ? { ...table, all: path } : { ...table, view: path });
  }
  const databases = new Map<
    string,
    { path: string; database: NotionDatabase; shown?: readonly string[] }
  >();
  for (const [key, { all, view }] of tables) {
    const path = all ?? view;
    if (path === undefined) continue;
    const database = readDatabase(await read(path));
    if (all !== undefined && view !== undefined) {
      const [header = []] = parseCsv(await read(view));
      databases.set(key, { path, database, shown: header.map((name) => name.trim()) });
    } else {
      databases.set(key, { path, database });
    }
  }

  // A link to a table goes to its database, or to the page of its ID when
  // Notion wrote the page and not the table, as for a linked view.
  const pageOf = new Map<string, string>();
  for (const path of paths) {
    const key = keyOf(path);
    if (/\.md$/i.test(path) && !pageOf.has(key)) pageOf.set(key, path);
  }

  // Where a link to a path in the export goes, if it is one: a page, a database or a file.
  const target = (path: string): string | undefined => {
    if (/\.csv$/i.test(path)) {
      const key = keyOf(path, false);
      const goes = databases.get(key)?.path ?? pageOf.get(key);
      return goes === undefined ? undefined : place(goes);
    }
    return has.has(path) ? place(path) : undefined;
  };

  // Each page, with its title line taken; each database's rows, the pages in its folder.
  const files: PlannedFile[] = [];
  const pages: Page[] = [];
  const rowsOf = new Map<string, Page[]>();
  for (const path of paths) {
    if (/\.csv$/i.test(path)) continue;
    if (!/\.md$/i.test(path)) {
      files.push({ from: originals.get(path) ?? path, to: place(path) });
      continue;
    }
    const slash = path.lastIndexOf("/");
    let body = await read(path);
    // The title line, which the note's name holds.
    const heading = /^(?:\uFEFF)?#[ \t]+([^\n]*?)[ \t]*\r?\n(?:[ \t]*\r?\n)?/.exec(body);
    const title = (heading?.[1] ?? notionStem(path.slice(slash + 1))).trim();
    if (heading !== null) body = body.slice(heading[0].length);
    const page: Page = { path, title, body, aliases: [], properties: [], values: new Map() };
    // A title its file's name cannot hold, kept as an alias.
    if (title !== "" && safeName(title) !== title) page.aliases.push(title);
    pages.push(page);
    if (slash === -1) continue;
    const table = keyOf(path.slice(0, slash));
    if (databases.has(table)) listUnder(rowsOf, table, page);
  }

  // A row's properties, the lines at its top that name its database's columns,
  // and the lines of each table that no row's page holds.
  const titleColumns = new Map<string, number>();
  const unheld = new Map<string, (readonly string[])[]>();
  for (const [key, { database }] of databases) {
    const rows = rowsOf.get(key) ?? [];
    const titleColumn = titleColumnOf(
      database,
      rows.map((row) => row.title),
    );
    const columns = new Map(database.keys.map((name, column) => [name, column]));
    for (const row of rows) readRow(row, database, columns, titleColumn);
    titleColumns.set(key, titleColumn);
    unheld.set(key, linesWithoutPages(database, titleColumn, rows));
  }

  const notes: PlannedNote[] = [];
  for (const page of pages) {
    const slash = page.path.lastIndexOf("/");
    const properties: PropertyEntry[] = [
      ...(page.aliases.length === 0 ? [] : [{ key: "aliases", value: page.aliases }]),
      ...page.properties,
    ];
    const body = relink(page.body, slash === -1 ? "" : page.path.slice(0, slash), target, () => {
      missedLinks++;
    });
    notes.push({ path: place(page.path), text: noteText(properties, body) });
  }

  // Each database's note, and a row for each line of its table that has no page.
  for (const [key, { path, database, shown }] of databases) {
    const titleColumn = titleColumns.get(key) ?? 0;
    const keys = database.keys.filter((_, column) => column !== titleColumn);
    // A view of the title alone shows no other column.
    const visible =
      shown === undefined ? keys : [...new Set(shown.filter((name) => keys.includes(name)))];
    const schema: JsonValue = {
      properties: keys.map((name) => ({
        key: name,
        type: database.types[database.keys.indexOf(name)] ?? "text",
      })),
      views: [{ name: "Table", layout: "table", visible }],
    };
    notes.push({
      path: place(path),
      text: serializeMarkdown({ properties: [{ key: "database", value: schema }], content: [] })
        .text,
    });
    const rows = place(path).replace(/\.md$/, "");
    const rowName = freeNames();
    for (const existing of notes) {
      if (
        existing.path.startsWith(`${rows}/`) &&
        !existing.path.slice(rows.length + 1).includes("/")
      ) {
        rowName(existing.path.slice(rows.length + 1, -3));
      }
    }
    for (const line of unheld.get(key) ?? []) {
      const written = (line[titleColumn] ?? "").trim();
      const entries: PropertyEntry[] = [];
      if (written !== "" && safeName(written) !== written) {
        entries.push({ key: "aliases", value: [written] });
      }
      database.keys.forEach((name, column) => {
        const cell = line[column] ?? "";
        if (column !== titleColumn && cell.trim() !== "") {
          entries.push({ key: name, value: valueOf(cell, database.types[column] ?? "text") });
        }
      });
      notes.push({
        path: `${rows}/${rowName(safeName(written))}.md`,
        text: serializeMarkdown({ properties: entries, content: [] }).text,
      });
    }
  }
  if (missedLinks > 0) {
    warnings.push(
      `${String(missedLinks)} links name pages or files the export does not have; they are as Notion wrote them.`,
    );
  }
  return { notes, files, warnings };
}
