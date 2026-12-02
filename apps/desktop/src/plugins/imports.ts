// A database a plugin hands the app to import, read as it crosses:
// its shape and its limits only. What the vault makes of it, and whether
// its values fit its properties, the import's plan decides
// (`databaseImports.ts`).
import {
  type DatabaseImport,
  type ImportedProperty,
  type ImportedRow,
  type ImportedType,
  type Json,
  importedTypes,
  isJsonObject,
} from "@nether/plugin-api";

/** How much one import may hold. */
export const importLimits = {
  properties: 30,
  options: 200,
  rows: 1000,
  /** Characters of a name, a key, a title or an option. */
  name: 200,
  /** Characters of a source. */
  source: 2000,
  /** Characters of a row's text. */
  text: 100_000,
} as const;

function textOf(value: Json | undefined, what: string, limit: number): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${what} is missing.`);
  if (value.length > limit) throw new Error(`${what} is longer than ${String(limit)} characters.`);
  return value.trim();
}

function listOf(value: Json | undefined, what: string, limit: number): readonly Json[] {
  if (!Array.isArray(value)) throw new Error(`${what} is not a list.`);
  const list: readonly Json[] = value;
  if (list.length > limit) throw new Error(`${what} holds more than ${String(limit)}.`);
  return list;
}

function propertyOf(value: Json, at: number): ImportedProperty {
  const what = `properties[${String(at)}]`;
  if (!isJsonObject(value)) throw new Error(`${what} is not an object.`);
  const key = textOf(value.key, `${what}.key`, importLimits.name);
  const type = value.type;
  if (typeof type !== "string" || !(importedTypes as readonly string[]).includes(type)) {
    throw new Error(`${what}.type is not one of ${importedTypes.join(", ")}.`);
  }
  const options =
    value.options === undefined
      ? undefined
      : listOf(value.options, `${what}.options`, importLimits.options).map((option, index) =>
          textOf(option, `${what}.options[${String(index)}]`, importLimits.name),
        );
  return { key, type: type as ImportedType, ...(options === undefined ? {} : { options }) };
}

function rowOf(value: Json, at: number): ImportedRow {
  const what = `rows[${String(at)}]`;
  if (!isJsonObject(value)) throw new Error(`${what} is not an object.`);
  if (!isJsonObject(value.values)) throw new Error(`${what}.values is not an object.`);
  const text = value.text;
  if (text !== undefined && typeof text !== "string") throw new Error(`${what}.text is not text.`);
  if (typeof text === "string" && text.length > importLimits.text) {
    throw new Error(`${what}.text is longer than ${String(importLimits.text)} characters.`);
  }
  return {
    title: textOf(value.title, `${what}.title`, importLimits.name),
    values: value.values,
    ...(text === undefined ? {} : { text }),
  };
}

/** A database to import, as a plugin sent it; it throws saying what does not read. */
export function readDatabaseImport(value: Json | undefined): DatabaseImport {
  if (!isJsonObject(value)) throw new Error("A database to import is a JSON object.");
  const properties = listOf(value.properties, "properties", importLimits.properties).map(
    propertyOf,
  );
  const keys = new Set<string>();
  for (const { key } of properties) {
    if (keys.has(key)) throw new Error(`properties has ${key} twice.`);
    keys.add(key);
  }
  const match = textOf(value.match, "match", importLimits.name);
  if (!keys.has(match)) throw new Error(`match names ${match}, which properties do not have.`);
  return {
    name: textOf(value.name, "name", importLimits.name),
    source: textOf(value.source, "source", importLimits.source),
    match,
    properties,
    rows: listOf(value.rows, "rows", importLimits.rows).map(rowOf),
  };
}
