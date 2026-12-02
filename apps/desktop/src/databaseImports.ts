// A database a plugin imports, as the app plans and makes it.
// The first import of a source makes a database at the vault's top, its
// rows in the folder beside it. Importing the same source again finds that
// database by the source its note keeps, and each row by its `match`
// value: a row already there gets the plugin's values and keeps its text
// and every other property; any other row is made. Nothing is written
// until the person agrees to the plan, and no row is ever removed.
import {
  type DatabaseSchema,
  type JsonValue,
  type NoteId,
  type PropertyEntry,
  checkRow,
} from "@nether/core";
import { databaseKey, readDatabase, rowFolder, writeDatabase } from "@nether/database";
import type { LinkGraph } from "@nether/graph";
import { freeNames, parseMarkdown, safeName, serializeMarkdown } from "@nether/markdown";
import type { DatabaseImport, DatabaseImported } from "@nether/plugin-api";
import { ChangedOnDisk, type Vault } from "@nether/storage";
import { freeTop } from "./importNotes.ts";

/** The frontmatter key a database a plugin imported keeps its source in. */
export const sourceKey = "source";

/** A row the import makes. */
export interface MadeRow {
  readonly title: string;
  readonly path: string;
  readonly text: string;
}

/** A row the import changes: the plugin's values that differ from the row's. */
export interface ChangedRow {
  readonly id: NoteId;
  readonly title: string;
  readonly path: string;
  /** Every value the plugin gives, written whole; `changes` names those that differ. */
  readonly values: readonly PropertyEntry[];
  readonly changes: readonly string[];
}

export interface DatabasePlan {
  readonly name: string;
  /** The database note's path. */
  readonly path: string;
  /** Its text, when the import makes it; none when it is there already. */
  readonly made?: string;
  readonly rows: readonly MadeRow[];
  readonly changed: readonly ChangedRow[];
  /** Rows already there whose values are the same. */
  readonly same: number;
  /** What the person should know, as a row given twice. */
  readonly warnings: readonly string[];
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The schema of a database the import makes: its properties, with every value given as an option, and a table of them all. */
function schemaOf(database: DatabaseImport): DatabaseSchema {
  const used = new Map<string, Set<string>>();
  for (const row of database.rows) {
    for (const [key, value] of Object.entries(row.values)) {
      const values = Array.isArray(value) ? value : [value];
      for (const each of values) {
        if (typeof each !== "string" || each === "") continue;
        const set = used.get(key) ?? new Set<string>();
        set.add(each);
        used.set(key, set);
      }
    }
  }
  const properties = database.properties.map(({ key, type, options }) => {
    if (type !== "select" && type !== "multiSelect") return { key, type };
    const names = [...(options ?? [])];
    for (const value of used.get(key) ?? []) if (!names.includes(value)) names.push(value);
    return { key, type, options: names.map((name) => ({ name })) };
  });
  const keys = database.properties.map(({ key }) => key);
  // No relation is made, so no link needs finding.
  return readDatabase(
    { properties, views: [{ name: "Table", layout: "table", visible: keys }] },
    () => undefined,
    database.name,
  );
}

/** A row's values, checked against the database's properties; it throws saying which does not fit. */
function valuesOf(
  database: DatabaseImport,
  schema: DatabaseSchema,
  at: number,
): readonly PropertyEntry[] {
  const keys = new Set(database.properties.map(({ key }) => key));
  const entries: PropertyEntry[] = [];
  for (const [key, value] of Object.entries(database.rows[at]?.values ?? {})) {
    if (!keys.has(key)) {
      throw new Error(`rows[${String(at)}].values has ${key}, which properties do not have.`);
    }
    entries.push({ key, value });
  }
  checkRow(entries, schema, `rows[${String(at)}].values`);
  return entries;
}

function noteText(properties: readonly PropertyEntry[], text: string): string {
  return serializeMarkdown({ properties, content: parseMarkdown(text).content }).text;
}

/** The database a source was imported into before, by the source its note keeps. */
export function importedDatabase(graph: LinkGraph, source: string): string | undefined {
  for (const note of graph.notes()) {
    const properties = note.index.properties;
    if (
      properties.some((entry) => entry.key === databaseKey) &&
      properties.some((entry) => entry.key === sourceKey && entry.value === source)
    ) {
      return note.path;
    }
  }
  return undefined;
}

/**
 * What importing `database` would make and change in the vault; it throws
 * saying what does not fit, before anything is written.
 */
export function planDatabaseImport(
  vault: Vault,
  graph: LinkGraph,
  database: DatabaseImport,
): DatabasePlan {
  const schema = schemaOf(database);
  const rows = database.rows.map((_, at) => valuesOf(database, schema, at));
  const warnings: string[] = [];
  const found = importedDatabase(graph, database.source);
  const path = found ?? `${freeTop(vault, safeName(database.name, "Imported"))}.md`;
  const folder = rowFolder(path);
  // The rows there already, by their match value.
  const existing = new Map<
    string,
    {
      readonly id: NoteId;
      readonly path: string;
      readonly title: string;
      readonly values: readonly PropertyEntry[];
    }
  >();
  if (found !== undefined) {
    for (const note of graph.notes()) {
      if (!note.path.startsWith(`${folder}/`) || note.path.slice(folder.length + 1).includes("/")) {
        continue;
      }
      const value = note.index.properties.find((entry) => entry.key === database.match)?.value;
      if (value === undefined || value === null) continue;
      existing.set(JSON.stringify(value), {
        id: note.id,
        path: note.path,
        title: note.title,
        values: note.index.properties,
      });
    }
  }
  const named = freeNames();
  const freeName = (title: string): string => {
    for (;;) {
      const candidate = named(safeName(title, "Row"));
      const rowPath = `${folder}/${candidate}.md`;
      if (vault.noteAt(rowPath) === undefined && !vault.files().includes(rowPath)) return rowPath;
    }
  };
  const made: MadeRow[] = [];
  const changed: ChangedRow[] = [];
  const seen = new Set<string>();
  let unchanged = 0;
  database.rows.forEach((row, at) => {
    const values = rows[at] ?? [];
    const match = values.find((entry) => entry.key === database.match)?.value;
    const key = JSON.stringify(match ?? null);
    if (match === undefined || match === null) {
      warnings.push(`${row.title} has no ${database.match}: it is left out.`);
      return;
    }
    if (seen.has(key)) {
      warnings.push(`${row.title} is given twice: the first is kept.`);
      return;
    }
    seen.add(key);
    const there = existing.get(key);
    if (there === undefined) {
      const rowPath = freeName(row.title);
      made.push({ title: row.title, path: rowPath, text: noteText(values, row.text ?? "") });
      return;
    }
    const changes = values
      .filter(
        (entry) => !same(there.values.find((each) => each.key === entry.key)?.value, entry.value),
      )
      .map((entry) => entry.key);
    if (changes.length === 0) {
      unchanged++;
      return;
    }
    changed.push({ id: there.id, title: there.title, path: there.path, values, changes });
  });
  return {
    name: database.name,
    path,
    ...(found === undefined
      ? {
          made: noteText(
            [
              { key: databaseKey, value: writeDatabase(schema, () => "") },
              { key: sourceKey, value: database.source },
            ],
            "",
          ),
        }
      : {}),
    rows: made,
    changed,
    same: unchanged,
    warnings,
  };
}

/** Sets several properties of a note at once, from the file as it is now; the rest stays as it is. */
async function setProperties(
  vault: Vault,
  id: NoteId,
  values: readonly PropertyEntry[],
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const file = await vault.read(id);
    if (file.missing === true || file.binary === true) return;
    const parsed = parseMarkdown(file.text);
    if (parsed.frontmatterError !== undefined) throw new Error(parsed.frontmatterError);
    // The plugin's values where the row has those keys, then those it lacks; the rest as it was.
    const properties = [
      ...parsed.properties.map((entry) => values.find((each) => each.key === entry.key) ?? entry),
      ...values.filter((entry) => !parsed.properties.some((each) => each.key === entry.key)),
    ];
    const text = serializeMarkdown({ ...parsed, properties }, { source: parsed.source }).text;
    try {
      await vault.write(id, text, file.hash);
      return;
    } catch (error) {
      if (!(error instanceof ChangedOnDisk) || attempt >= 2) throw error;
    }
  }
}

/** Makes what a plan says: the database if it is new, its new rows, and the plugin's values in rows already there. */
export async function makeDatabaseImport(
  vault: Vault,
  plan: DatabasePlan,
): Promise<DatabaseImported> {
  if (plan.made !== undefined) await vault.create(plan.path, plan.made);
  for (const row of plan.rows) await vault.create(row.path, row.text);
  for (const row of plan.changed) await setProperties(vault, row.id, row.values);
  return { path: plan.path, made: plan.rows.length, changed: plan.changed.length };
}
