// A Notion export: names without IDs, pages and their subpages, databases
// with their rows, links made wiki links, and no text lost on the way.
import { describe, expect, it } from "vitest";
import {
  type ImportSource,
  notionStem,
  parseMarkdown,
  planNotion,
  readNotionDate,
} from "../src/index.ts";

const id = (digit: string) => digit.repeat(32);
const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");

const workspace = `Workspace ${id("1")}`;
const plan = `Plan Q3 Q4 ${id("3")}`;
const projects = `Projects ${id("2")}`;

const files: Record<string, string> = {
  [`${workspace}.md`]: [
    "# Workspace",
    "",
    `Welcome to the [Projects](${enc(`${projects}.csv`)}) and our [Plan](${enc(`${workspace}/${plan}.md`)}).`,
    "",
    `![Diagram](${enc(`${workspace}/diagram.png`)})`,
    "",
    "> A quote, with **bold** text.",
    "",
    "| Col | Link |",
    "| --- | --- |",
    `| a | [Plan](${enc(`${workspace}/${plan}.md`)}) |`,
    "",
    `See [the web](https://example.com), [a heading](${enc(`${workspace}/${plan}.md`)}#Steps) and [missing](${enc(`Gone ${id("9")}.md`)}).`,
    "",
    "`[code](Not%20a%20link.md)`",
    "",
  ].join("\n"),
  [`${workspace}/${plan}.md`]: [
    "# Plan: Q3/Q4",
    "",
    "Steps:",
    "",
    "- [ ] Write it",
    "- [x] Ship it",
    "",
    `Back to [Workspace](../${enc(`${workspace}.md`)}).`,
    "",
  ].join("\n"),
  [`${workspace}/diagram.png`]: "PNG",
  [`${projects}.csv`]: "Name,Status\nLaunch,In progress\nSite,Done\nOrphan,Todo\n",
  [`${projects}_all.csv`]: [
    "Name,Status,Points,Due,Done,Link,Tags",
    'Launch,In progress,3,"October 30, 2026",Yes,https://example.com,"web, launch"',
    'Site,Done,5,"November 2, 2026 3:45 PM",No,,',
    "Orphan,Todo,,,No,,",
  ].join("\n"),
  [`${projects}/Launch ${id("4")}.md`]: [
    "# Launch",
    "",
    "Status: In progress",
    "Points: 3",
    "Due: October 30, 2026",
    "Done: Yes",
    "Link: https://example.com",
    "Tags: web, launch",
    "",
    `The launch notes, with a [link to Site](${enc(`Site ${id("5")}.md`)}).`,
    "Note: this line is the page's own.",
    "",
  ].join("\n"),
  [`${projects}/Site ${id("5")}.md`]: [
    "# Site",
    "",
    "Status: Done",
    "Points: 5",
    "Due: November 2, 2026 3:45 PM",
    "Done: No",
    "",
    "Site notes.",
    "",
  ].join("\n"),
};

function source(entries: Record<string, string>): ImportSource {
  return {
    name: "Export",
    files: Object.keys(entries).map((path) => ({ path, size: entries[path]?.length ?? 0 })),
    readText: (path) => Promise.resolve(entries[path] ?? ""),
  };
}

const planned = planNotion(source(files), "Export");
const noteAt = async (path: string) =>
  (await planned).notes.find((note) => note.path === path)?.text;

describe("planNotion", () => {
  it("names every page and folder without its ID, a page's subpages in the folder beside it", async () => {
    const { notes, files: copied } = await planned;
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Export/Projects.md",
      "Export/Projects/Launch.md",
      "Export/Projects/Orphan.md",
      "Export/Projects/Site.md",
      "Export/Workspace.md",
      "Export/Workspace/Plan Q3 Q4.md",
    ]);
    expect(copied).toEqual([
      { from: `${workspace}/diagram.png`, to: "Export/Workspace/diagram.png" },
    ]);
  });

  it("makes links to pages, databases and files wiki links, and leaves the rest as written", async () => {
    expect(await noteAt("Export/Workspace.md")).toBe(
      [
        "Welcome to the [[Export/Projects]] and our [[Export/Workspace/Plan Q3 Q4|Plan]].",
        "",
        "![[Export/Workspace/diagram.png|Diagram]]",
        "",
        "> A quote, with **bold** text.",
        "",
        "| Col | Link |",
        "| --- | --- |",
        "| a | [[Export/Workspace/Plan Q3 Q4\\|Plan]] |",
        "",
        `See [the web](https://example.com), [[Export/Workspace/Plan Q3 Q4#Steps|a heading]] and [missing](${enc(`Gone ${id("9")}.md`)}).`,
        "",
        "`[code](Not%20a%20link.md)`",
        "",
      ].join("\n"),
    );
    expect((await planned).warnings).toEqual([
      "1 links name pages or files the export does not have; they are as Notion wrote them.",
    ]);
  });

  it("keeps a title its file's name cannot hold as the note's alias", async () => {
    const text = (await noteAt("Export/Workspace/Plan Q3 Q4.md")) ?? "";
    expect(parseMarkdown(text).properties).toEqual([{ key: "aliases", value: ["Plan: Q3/Q4"] }]);
    expect(text).toContain("Back to [[Export/Workspace]].");
  });

  it("makes a database of its fullest table, typing each column, showing the exported view's columns, and a row's lines its properties", async () => {
    expect(parseMarkdown((await noteAt("Export/Projects.md")) ?? "").properties).toEqual([
      {
        key: "database",
        value: {
          properties: [
            { key: "Status", type: "text" },
            { key: "Points", type: "number" },
            { key: "Due", type: "date" },
            { key: "Done", type: "checkbox" },
            { key: "Link", type: "url" },
            { key: "Tags", type: "text" },
          ],
          // Projects.csv, the view it was exported from, shows only these.
          views: [{ name: "Table", layout: "table", visible: ["Status"] }],
        },
      },
    ]);
    const launch = parseMarkdown((await noteAt("Export/Projects/Launch.md")) ?? "");
    expect(launch.properties).toEqual([
      { key: "Status", value: "In progress" },
      { key: "Points", value: 3 },
      { key: "Due", value: "2026-10-30" },
      { key: "Done", value: true },
      { key: "Link", value: "https://example.com" },
      { key: "Tags", value: "web, launch" },
    ]);
    expect(await noteAt("Export/Projects/Launch.md")).toMatch(
      /\n---\nThe launch notes, with a \[\[Export\/Projects\/Site\|link to Site\]\]\.\nNote: this line is the page's own\.\n$/,
    );
    expect(
      parseMarkdown((await noteAt("Export/Projects/Site.md")) ?? "").properties,
    ).toContainEqual({ key: "Due", value: "2026-11-02T15:45" });
    // A line of the table with no page of its own.
    expect(parseMarkdown((await noteAt("Export/Projects/Orphan.md")) ?? "").properties).toEqual([
      { key: "Status", value: "Todo" },
      { key: "Done", value: false },
    ]);
  });

  it("loses no text: every word of every page reaches the vault", async () => {
    const out = (await planned).notes
      .map((note) => note.text)
      .join("\n")
      .toLowerCase();
    const words = (text: string) =>
      text
        // Link addresses, which become where the links go, and dates and checkboxes,
        // which become ISO dates and true or false: the test above checks those.
        .replace(/\]\([^)]*\)/g, "]")
        .replace(/[A-Z][a-z]+ \d{1,2}, \d{4}( \d{1,2}:\d{2} [AP]M)?/g, "")
        .replace(/: (Yes|No)$/gm, ":")
        .toLowerCase()
        .match(/[\p{L}\p{N}]{2,}/gu) ?? [];
    for (const [path, text] of Object.entries(files)) {
      if (!path.endsWith(".md")) continue;
      for (const word of words(text)) expect(out, `${word} from ${path}`).toContain(word);
    }
  });
});

// As Notion's export comes today: a folder named `Export-<uuid>` holds it,
// with an index.html of its pages; tables start with a byte order mark, end
// lines with CRLF and keep a title's last space; and a row that mentions a
// date has `@Today` as its page's title but the date as the table's. A
// linked view is a page with the ID its link gives a table. Names can come
// decomposed, as macOS writes them, and a second part unpacked beside the first.
describe("planNotion on an export as Notion wraps it", () => {
  const root = "Export-d2b14fbf-86de-4508-a1b2-6515ff8d7aab";
  const habits = `Habit Tracker ${id("a")}`;
  const home = `Home ${id("b")}`;
  // Café with its accent apart, and Crème with its accent in its letter.
  const cafe = `Cafe${String.fromCodePoint(0x301)}`;
  const creme = `Cre${String.fromCodePoint(0x300)}me`;
  const composed = (text: string) => text.normalize("NFC");
  const wrapped: Record<string, string> = {
    [`${root}/index.html`]: "<html><body><ul><li>Home</li></ul></body></html>",
    [`__MACOSX/${root}/._${home}.md`]: "macOS",
    [`${root}/${home}.md`]: [
      "# Home",
      "",
      `See [the habits](${enc(`${habits}.csv`)}), [My tasks](${enc(`${home}/My tasks ${id("9")}.csv`)}),`,
      `[${composed(cafe)}](${enc(`${composed(cafe)} ${id("8")}.md`)}) and [${composed(creme)}](${enc(`${creme} ${id("7")}.md`)}).`,
      "",
      `![Photo](${enc(`${home}/photo.png`)})`,
      "",
    ].join("\n"),
    [`${root}/${home}/My tasks ${id("9")}.md`]: "# My tasks",
    [`${root}/${home}/photo.png`]: "PNG",
    [`${root}/${cafe} ${id("8")}.md`]: "# Café\n\nCoffee.\n",
    [`${root}/${composed(creme)} ${id("7")}.md`]: "# Crème\n\nCream.\n",
    [`${id("4")}_${root}-Part-2/Later ${id("5")}.md`]: "# Later\n\nFrom the second part.\n",
    [`${root}/${habits}.csv`]: [
      "\uFEFFDate,Ran today",
      '"@August 6, 2025 ",No',
      '"@August 5, 2025 ",Yes',
      '"@August 4, 2025 ",No',
      '"@August 3, 2025 ",No',
      "",
    ].join("\r\n"),
    [`${root}/${habits}_all.csv`]: [
      "\uFEFFDate,Ran today,Full date,Note",
      '"@August 6, 2025 ",No,"August 6, 2025 6:21 AM",',
      '"@August 5, 2025 ",Yes,"August 5, 2025 6:02 AM",',
      '"@August 4, 2025 ",No,,Rest',
      '"@August 3, 2025 ",No,,Rest',
      "",
    ].join("\r\n"),
    [`${root}/${habits}/@Today ${id("c")}.md`]:
      "# @Today\n\nRan today: No\nFull date: August 6, 2025 6:21 AM\n\nA walk.",
    [`${root}/${habits}/@Yesterday ${id("d")}.md`]:
      "# @Yesterday\n\nRan today: Yes\nFull date: August 5, 2025 6:02 AM",
    // Two pages whose values are the same: which line is whose, nothing tells.
    [`${root}/${habits}/@Last Monday ${id("e")}.md`]: "# @Last Monday\n\nRan today: No\nNote: Rest",
    [`${root}/${habits}/@Last Sunday ${id("f")}.md`]: "# @Last Sunday\n\nRan today: No\nNote: Rest",
  };
  const plan = planNotion(source(wrapped), "Notion");
  const at = async (path: string) =>
    parseMarkdown((await plan).notes.find((note) => note.path === path)?.text ?? "");

  it("leaves the folders Notion wraps the export in, its index and macOS's metadata behind", async () => {
    const { notes, files: copied } = await plan;
    expect(notes.map((note) => note.path).sort()).toEqual([
      `Notion/${composed(cafe)}.md`,
      `Notion/${composed(creme)}.md`,
      "Notion/Habit Tracker.md",
      "Notion/Habit Tracker/@August 3, 2025.md",
      "Notion/Habit Tracker/@August 4, 2025.md",
      "Notion/Habit Tracker/@Last Monday.md",
      "Notion/Habit Tracker/@Last Sunday.md",
      "Notion/Habit Tracker/@Today.md",
      "Notion/Habit Tracker/@Yesterday.md",
      "Notion/Home.md",
      "Notion/Home/My tasks.md",
      "Notion/Later.md",
    ]);
    // A file is copied from where it is in the ZIP.
    expect(copied).toEqual([{ from: `${root}/${home}/photo.png`, to: "Notion/Home/photo.png" }]);
  });

  it("links a table's link to the page of its ID, and names in either Unicode form", async () => {
    expect((await plan).notes.find((note) => note.path === "Notion/Home.md")?.text).toBe(
      [
        `See [[Notion/Habit Tracker|the habits]], [[Notion/Home/My tasks]],`,
        `[[Notion/${composed(cafe)}]] and [[Notion/${composed(creme)}]].`,
        "",
        "![[Notion/Home/photo.png|Photo]]",
        "",
      ].join("\n"),
    );
    expect((await plan).warnings).toEqual([]);
  });

  it("makes a page whose title the table writes otherwise one row, the table's title its alias", async () => {
    const today = await at("Notion/Habit Tracker/@Today.md");
    expect(today.properties).toEqual([
      { key: "aliases", value: ["@August 6, 2025"] },
      { key: "Ran today", value: false },
      { key: "Full date", value: "2025-08-06T06:21" },
    ]);
    expect((await plan).notes.find((note) => note.path.endsWith("/@Today.md"))?.text).toMatch(
      /\n---\nA walk\.$/,
    );
    expect((await at("Notion/Habit Tracker/@Yesterday.md")).properties).toContainEqual({
      key: "aliases",
      value: ["@August 5, 2025"],
    });
  });

  it("keeps a line as its own row when more than one page could be its", async () => {
    expect((await at("Notion/Habit Tracker/@August 4, 2025.md")).properties).toEqual([
      { key: "Ran today", value: false },
      { key: "Note", value: "Rest" },
    ]);
    expect((await at("Notion/Habit Tracker/@Last Monday.md")).properties).toEqual([
      { key: "Ran today", value: false },
      { key: "Note", value: "Rest" },
    ]);
  });

  it("shows the columns of the view it was exported from", async () => {
    expect((await at("Notion/Habit Tracker.md")).properties).toEqual([
      {
        key: "database",
        value: {
          properties: [
            { key: "Ran today", type: "checkbox" },
            { key: "Full date", type: "date" },
            { key: "Note", type: "text" },
          ],
          views: [{ name: "Table", layout: "table", visible: ["Ran today"] }],
        },
      },
    ]);
  });
});

describe("planNotion pairing folders", () => {
  it("pairs a table and its folder of rows by Notion's ID when their names differ", async () => {
    const { notes } = await planNotion(
      source({
        [`Reading list for the s ${id("1")}.csv`]: "Name,Status\nDune,Read\n",
        [`Reading list for the summer ${id("1")}/Dune ${id("2")}.md`]:
          "# Dune\n\nStatus: Read\n\nSand.\n",
      }),
      "Notion",
    );
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Notion/Reading list for the summer.md",
      "Notion/Reading list for the summer/Dune.md",
    ]);
    const dune = notes.find((note) => note.path.endsWith("/Dune.md"))?.text ?? "";
    expect(parseMarkdown(dune).properties).toEqual([{ key: "Status", value: "Read" }]);
  });

  it("pairs a folder named without an ID with the one page or table of its name beside it", async () => {
    const { notes } = await planNotion(
      source({
        [`Tasks ${id("1")}.csv`]: "Name,Status\nWrite,Doing\n",
        "Tasks/Write.md": "# Write\n\nStatus: Doing\n\nThe draft.\n",
        [`Plan ${id("2")}.md`]: "# Plan\n\nSteps.\n",
        "Plan/Step one.md": "# Step one\n\nFirst.\n",
      }),
      "Notion",
    );
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Notion/Plan.md",
      "Notion/Plan/Step one.md",
      "Notion/Tasks.md",
      "Notion/Tasks/Write.md",
    ]);
    const write = notes.find((note) => note.path === "Notion/Tasks/Write.md")?.text ?? "";
    expect(parseMarkdown(write).properties).toEqual([{ key: "Status", value: "Doing" }]);
  });

  it("pairs a folder named without an ID with the table of its name, before a page with an ID", async () => {
    const { notes } = await planNotion(
      source({
        "Tasks.csv": "Name,Status\nWrite,Doing\n",
        "Tasks/Write.md": "# Write\n\nStatus: Doing\n",
        [`Tasks ${id("1")}.md`]: "# Tasks\n\nAnother page.\n",
      }),
      "Notion",
    );
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Notion/Tasks 2.md",
      "Notion/Tasks.md",
      "Notion/Tasks/Write.md",
    ]);
    const write = notes.find((note) => note.path === "Notion/Tasks/Write.md")?.text ?? "";
    expect(parseMarkdown(write).properties).toEqual([{ key: "Status", value: "Doing" }]);
  });

  it("finds the title column though a row's title is empty", async () => {
    const { notes } = await planNotion(
      source({
        [`Tasks ${id("1")}.csv`]: "Name,Notes,Status\nA,,Todo\nB,,Doing\n,,Done\nOrphan,,Todo\n",
        [`Tasks ${id("1")}/A ${id("2")}.md`]: "# A\n\nStatus: Todo\n",
        [`Tasks ${id("1")}/B ${id("3")}.md`]: "# B\n\nStatus: Doing\n",
        [`Tasks ${id("1")}/Untitled ${id("4")}.md`]: "# \n\nStatus: Done\n",
      }),
      "Notion",
    );
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Notion/Tasks.md",
      "Notion/Tasks/A.md",
      "Notion/Tasks/B.md",
      "Notion/Tasks/Orphan.md",
      "Notion/Tasks/Untitled.md",
    ]);
    const database = parseMarkdown(
      notes.find((note) => note.path === "Notion/Tasks.md")?.text ?? "",
    );
    expect(database.properties[0]?.value).toMatchObject({
      properties: [
        { key: "Notes", type: "text" },
        { key: "Status", type: "text" },
      ],
    });
  });

  it("shows no other column when the view exported shows only the title", async () => {
    const { notes } = await planNotion(
      source({
        [`Tasks ${id("1")}.csv`]: "Name\nWrite\n",
        [`Tasks ${id("1")}_all.csv`]: "Name,Status\nWrite,Doing\n",
      }),
      "Notion",
    );
    const database = parseMarkdown(
      notes.find((note) => note.path === "Notion/Tasks.md")?.text ?? "",
    );
    expect(database.properties[0]?.value).toMatchObject({
      properties: [{ key: "Status", type: "text" }],
      views: [{ name: "Table", layout: "table", visible: [] }],
    });
  });

  it("finds the title column of a table that does not start with it", async () => {
    const { notes } = await planNotion(
      source({
        [`Tasks ${id("1")}.csv`]: "Status,Name\nDoing,Write\n",
        [`Tasks ${id("1")}/Write ${id("2")}.md`]: "# Write\n\nStatus: Doing\n\nThe draft.\n",
      }),
      "Notion",
    );
    expect(notes.map((note) => note.path).sort()).toEqual([
      "Notion/Tasks.md",
      "Notion/Tasks/Write.md",
    ]);
    const write = notes.find((note) => note.path === "Notion/Tasks/Write.md")?.text ?? "";
    expect(parseMarkdown(write).properties).toEqual([{ key: "Status", value: "Doing" }]);
  });
});

describe("Notion's names and dates", () => {
  it("reads a name without its ID, and a date as rows write dates", () => {
    expect(notionStem(`Plan ${id("a")}.md`)).toBe("Plan");
    expect(notionStem(`Tasks ${id("b")}_all.csv`)).toBe("Tasks");
    expect(notionStem(`Release v1.2 ${id("c")}`, true)).toBe("Release v1.2");
    expect(notionStem("Plain.md")).toBe("Plain");
    expect(readNotionDate("October 30, 2026")).toBe("2026-10-30");
    expect(readNotionDate("March 3, 2026 12:05 AM")).toBe("2026-03-03T00:05");
    expect(readNotionDate("March 3, 2026 12:05 PM")).toBe("2026-03-03T12:05");
    expect(readNotionDate("Smarch 3, 2026")).toBeUndefined();
    expect(readNotionDate("2026-10-30")).toBeUndefined();
  });
});
