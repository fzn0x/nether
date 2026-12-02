// A database a plugin imports: planned before anything is written, made at
// a name the vault does not have, and imported again into the same
// database, each row found by its match value, getting the plugin's
// values while keeping its text and the person's own properties.
import { databaseKey } from "@nether/database";
import { LinkGraph, indexNote } from "@nether/graph";
import { parseMarkdown } from "@nether/markdown";
import type { DatabaseImport } from "@nether/plugin-api";
import { MemoryFiles, MemoryStore, Vault } from "@nether/storage";
import { afterEach, describe, expect, it } from "vitest";
import {
  importedDatabase,
  makeDatabaseImport,
  planDatabaseImport,
  sourceKey,
} from "../src/databaseImports.ts";

const watching: AbortController[] = [];
afterEach(() => {
  for (const controller of watching.splice(0)) controller.abort();
});

async function setUp(files: Record<string, string> = {}) {
  const memory = new MemoryFiles(files);
  const vault = new Vault(memory, new MemoryStore());
  await vault.open();
  const controller = new AbortController();
  watching.push(controller);
  void vault.watch(controller.signal);
  /** The link index of the vault's notes as their files are now. */
  const graph = async () => {
    const indexed = new LinkGraph();
    for (const note of vault.notes()) {
      const parsed = parseMarkdown((await memory.read(note.path)).text);
      indexed.set(note.id, note.path, indexNote(parsed, parsed.writtenIds));
    }
    return indexed;
  };
  const text = async (path: string) => (await memory.read(path)).text;
  return { memory, vault, graph, text };
}

const source = "https://github.com/fzn0x/nether/issues?state=all";

function issues(rows: DatabaseImport["rows"]): DatabaseImport {
  return {
    name: "fzn0x/nether issues",
    source,
    match: "url",
    properties: [
      { key: "number", type: "number" },
      { key: "state", type: "select", options: ["open", "closed"] },
      { key: "labels", type: "multiSelect" },
      { key: "updated", type: "date" },
      { key: "url", type: "url" },
    ],
    rows,
  };
}

const one = {
  title: "Search is slow",
  values: {
    number: 1,
    state: "open",
    labels: ["bug"],
    updated: "2026-11-30",
    url: "https://github.com/fzn0x/nether/issues/1",
  },
  text: "It takes a second.",
};
const two = {
  title: "Dark mode",
  values: {
    number: 2,
    state: "open",
    labels: ["idea", "ui"],
    updated: "2026-12-01",
    url: "https://github.com/fzn0x/nether/issues/2",
  },
};

describe("planDatabaseImport", () => {
  it("makes a database at the vault's top that keeps its source, its rows beside it", async () => {
    const { vault, graph, text } = await setUp();
    const plan = planDatabaseImport(vault, await graph(), issues([one, two]));
    // The name is made safe for a file, then numbered past what the vault has.
    expect(plan.path).toBe("fzn0x nether issues.md");
    const taken = await setUp({ "fzn0x nether issues.md": "Taken.\n" });
    const numbered = planDatabaseImport(taken.vault, await taken.graph(), issues([one]));
    expect(numbered.path).toBe("fzn0x nether issues 2.md");
    expect(plan.rows.map((row) => row.path)).toEqual([
      "fzn0x nether issues/Search is slow.md",
      "fzn0x nether issues/Dark mode.md",
    ]);
    expect(plan.changed).toEqual([]);
    expect(plan.same).toBe(0);
    expect(plan.warnings).toEqual([]);

    const done = await makeDatabaseImport(vault, plan);
    expect(done).toEqual({ path: plan.path, made: 2, changed: 0 });
    const database = parseMarkdown(await text(plan.path));
    expect(database.properties.find((entry) => entry.key === sourceKey)?.value).toBe(source);
    const schema = database.properties.find((entry) => entry.key === databaseKey)?.value;
    // Every label given becomes an option, after those the plugin named.
    expect(JSON.stringify(schema)).toContain('"idea"');
    expect(JSON.stringify(schema)).toContain('"closed"');
    const row = parseMarkdown(await text("fzn0x nether issues/Search is slow.md"));
    expect(row.properties).toEqual([
      { key: "number", value: 1 },
      { key: "state", value: "open" },
      { key: "labels", value: ["bug"] },
      { key: "updated", value: "2026-11-30" },
      { key: "url", value: "https://github.com/fzn0x/nether/issues/1" },
    ]);
    expect(await text("fzn0x nether issues/Search is slow.md")).toContain("It takes a second.");
    expect(importedDatabase(await graph(), source)).toBe(plan.path);
  });

  it("imports again into the same database, keeping each row's text and the person's properties", async () => {
    const { vault, graph, text, memory } = await setUp();
    await makeDatabaseImport(vault, planDatabaseImport(vault, await graph(), issues([one, two])));
    const path = "fzn0x nether issues/Search is slow.md";
    // The person writes in a row, and adds a property of their own.
    const edited = (await text(path))
      .replace("It takes a second.", "It takes a second.\n\nMy notes on it.")
      .replace("number: 1\n", "number: 1\npriority: high\n");
    await memory.write(path, edited, (await memory.read(path)).hash);
    await vault.settled();
    const closed = {
      ...one,
      values: { ...one.values, state: "closed" },
      text: "Changed upstream.",
    };
    const three = {
      title: "Search is slow",
      values: { ...one.values, number: 3, url: "https://github.com/fzn0x/nether/issues/3" },
    };
    const plan = planDatabaseImport(vault, await graph(), issues([closed, two, three]));
    expect(plan.made).toBeUndefined();
    expect(plan.path).toBe("fzn0x nether issues.md");
    expect(plan.changed.map((row) => [row.path, row.changes])).toEqual([[path, ["state"]]]);
    expect(plan.same).toBe(1);
    // A new row whose title a row has already is numbered.
    expect(plan.rows.map((row) => row.path)).toEqual(["fzn0x nether issues/Search is slow 2.md"]);

    expect(await makeDatabaseImport(vault, plan)).toEqual({
      path: "fzn0x nether issues.md",
      made: 1,
      changed: 1,
    });
    const after = await text(path);
    expect(after).toContain("state: closed");
    expect(after).toContain("priority: high");
    expect(after).toContain("My notes on it.");
    expect(after).not.toContain("Changed upstream.");
  });

  it("refuses values that do not fit before anything is written, and says what it left out", async () => {
    const { vault, graph } = await setUp();
    const indexed = await graph();
    expect(() =>
      planDatabaseImport(
        vault,
        indexed,
        issues([{ title: "Odd", values: { ...one.values, color: "red" } }]),
      ),
    ).toThrow("rows[0].values has color, which properties do not have.");
    expect(() =>
      planDatabaseImport(
        vault,
        indexed,
        issues([{ title: "Odd", values: { ...one.values, number: "one" } }]),
      ),
    ).toThrow("rows[0].values");
    const plan = planDatabaseImport(
      vault,
      indexed,
      issues([one, { ...one, title: "Again" }, { title: "No link", values: { number: 9 } }]),
    );
    expect(plan.rows.map((row) => row.title)).toEqual(["Search is slow"]);
    expect(plan.warnings).toEqual([
      "Again is given twice: the first is kept.",
      "No link has no url: it is left out.",
    ]);
    expect(vault.notes()).toEqual([]);
  });
});
