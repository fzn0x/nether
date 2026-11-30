// The Google Drive plugin (ADR 0090) on answers shaped as Drive's API
// reference shows them: `files.get` of a Doc, a Sheet, a PDF and a folder,
// `files.export` of a Doc as Markdown and a Sheet as CSV, a file's bytes by
// `alt=media`, and a file a connection may not read; links to
// docs.google.com and drive.google.com; and a card's action copying under
// the link in its note.
import type {
  Connection,
  HttpRequest,
  HttpResponse,
  LinkPreviewHandler,
  PluginContext,
} from "@nether/plugin-api";
import { describe, expect, it } from "vitest";
import {
  type Reach,
  copyLimit,
  docMarkdown,
  fetchFile,
  fileBytes,
  readFile,
  readLink,
  sheetCsv,
} from "../src/plugins/google-drive/drive.ts";
import plugin from "../src/plugins/google-drive/main.ts";
import {
  cardOf,
  copies,
  csvTable,
  fileName,
  kindOf,
  placeUnder,
  readCsv,
  sizeOf,
} from "../src/plugins/google-drive/view.ts";

const docId = "1aBcDeFgHiJkLmNoPqRsTuVwXyZ";

const drive: Connection = {
  id: "d1",
  service: "google-drive",
  name: "Google Drive (ada@example.org)",
  account: "ada@example.org",
  address: "https://www.googleapis.com/drive/v3/",
  web: "drive.google.com",
  where: "device",
};

/** A Doc, as `files.get` gives one with the plugin's fields. */
const doc = {
  id: docId,
  name: "Plan",
  mimeType: "application/vnd.google-apps.document",
  modifiedTime: "2026-11-17T09:30:00.000Z",
  owners: [{ displayName: "Ada Lovelace", emailAddress: "ada@example.org" }],
};

const ok = (body: unknown): HttpResponse => ({
  status: 200,
  headers: { "content-type": "application/json; charset=UTF-8" },
  text: JSON.stringify(body),
});

const status = (code: number): HttpResponse => ({
  status: code,
  headers: {},
  text: JSON.stringify({ error: { code } }),
});

function fakeReach(connections: Connection[], answers: ((request: HttpRequest) => HttpResponse)[]) {
  const sent: HttpRequest[] = [];
  const reach: Reach = {
    connections: {
      list: () => Promise.resolve(connections),
      add: () => Promise.resolve(),
      onChange: () => Promise.resolve({ dispose: () => Promise.resolve() }),
      allow: () => Promise.resolve(false),
    },
    http: {
      fetch(request) {
        sent.push(request);
        const answer = answers.shift();
        if (answer === undefined) return Promise.reject(new Error("Drive could not be reached."));
        return Promise.resolve(answer(request));
      },
    },
  };
  return { reach, sent };
}

describe("links", () => {
  it("name a file of docs.google.com or drive.google.com by its ID", () => {
    expect(readLink(`https://docs.google.com/document/d/${docId}/edit`)).toBe(docId);
    expect(readLink(`https://docs.google.com/spreadsheets/u/0/d/${docId}/edit#gid=0`)).toBe(docId);
    expect(readLink(`https://drive.google.com/file/d/${docId}/view?usp=sharing`)).toBe(docId);
    expect(readLink(`https://drive.google.com/drive/u/1/folders/${docId}`)).toBe(docId);
    expect(readLink(`https://drive.google.com/open?id=${docId}`)).toBe(docId);
    // A published Sheet's page, another site, http and no link name none.
    expect(readLink(`https://docs.google.com/spreadsheets/d/e/${docId}/pubhtml`)).toBeUndefined();
    expect(readLink(`https://example.org/document/d/${docId}`)).toBeUndefined();
    expect(readLink(`http://docs.google.com/document/d/${docId}`)).toBeUndefined();
    expect(readLink("not a link")).toBeUndefined();
  });
});

describe("files", () => {
  it("read as Drive gives them, a file that is not Google's with its size", () => {
    expect(readFile(doc)).toEqual({
      id: docId,
      name: "Plan",
      mimeType: "application/vnd.google-apps.document",
      owner: "Ada Lovelace",
      modified: "2026-11-17T09:30:00.000Z",
    });
    expect(
      readFile({ id: "p1", name: "Report.pdf", mimeType: "application/pdf", size: "2048" }),
    ).toMatchObject({ size: 2048, owner: "" });
    expect(readFile({ id: "x", name: "" })).toBeUndefined();
  });

  it("are read through the first connection that may, the others passed by", async () => {
    const other = { ...drive, id: "d2" };
    const fake = fakeReach([other, drive], [() => status(404), () => ok(doc)]);
    const found = await fetchFile(fake.reach, docId);
    expect(found?.connection.id).toBe("d1");
    expect(found?.file.name).toBe("Plan");
    expect(fake.sent.map((each) => each.connection)).toEqual(["d2", "d1"]);
    expect(fake.sent[1]?.url).toBe(
      `files/${docId}?fields=id%2Cname%2CmimeType%2CmodifiedTime%2Csize%2Cowners(displayName%2CemailAddress)&supportsAllDrives=true`,
    );
    // None added gives no card; none that may read it says so; a refused token says that.
    expect(await fetchFile(fakeReach([], []).reach, docId)).toBeUndefined();
    await expect(fetchFile(fakeReach([drive], [() => status(403)]).reach, docId)).rejects.toThrow(
      "None of your Google Drive connections may read this file.",
    );
    await expect(fetchFile(fakeReach([drive], [() => status(401)]).reach, docId)).rejects.toThrow(
      "Google refused the connection's token.",
    );
  });

  it("export a Doc as Markdown, a Sheet as CSV, and give another file's bytes", async () => {
    const file = readFile(doc);
    if (file === undefined) throw new Error("No file.");
    const fake = fakeReach(
      [drive],
      [
        () => ({ status: 200, headers: {}, text: "# Plan\n" }),
        () => ({ status: 200, headers: {}, text: "a,b\n1,2\n" }),
        () => ({ status: 200, headers: {}, bytes: new Uint8Array([37, 80]) }),
      ],
    );
    expect(await docMarkdown(fake.reach, drive, file)).toBe("# Plan\n");
    expect(await sheetCsv(fake.reach, drive, file)).toBe("a,b\n1,2\n");
    const pdf = { ...file, mimeType: "application/pdf", size: 2 };
    expect([...(await fileBytes(fake.reach, drive, pdf))]).toEqual([37, 80]);
    expect(fake.sent.map((each) => `${each.url ?? ""} ${each.as ?? "text"}`)).toEqual([
      `files/${docId}/export?mimeType=text%2Fmarkdown text`,
      `files/${docId}/export?mimeType=text%2Fcsv text`,
      `files/${docId}?alt=media&supportsAllDrives=true bytes`,
    ]);
    await expect(fileBytes(fake.reach, drive, { ...pdf, size: copyLimit + 1 })).rejects.toThrow(
      "larger than 20 MB",
    );
  });
});

describe("what the plugin shows and copies", () => {
  it("shows a card of the file's name, kind, owner and change, with Copy for what it copies", () => {
    const file = readFile(doc);
    if (file === undefined) throw new Error("No file.");
    expect(cardOf(file, "en")).toEqual({
      title: "Plan",
      site: "Google Drive",
      facts: [
        { name: "Kind", value: "Google Doc" },
        { name: "Owner", value: "Ada Lovelace" },
        { name: "Changed", value: "Nov 17, 2026" },
      ],
      actions: [{ id: "copy", name: "Copy into the note" }],
    });
    const folder = { ...file, mimeType: "application/vnd.google-apps.folder" };
    expect(cardOf(folder, "en").actions).toBeUndefined();
    expect(kindOf({ ...file, mimeType: "application/vnd.google-apps.spreadsheet" })).toBe(
      "Google Sheet",
    );
    expect(kindOf({ ...file, mimeType: "application/pdf" })).toBe("PDF");
    expect(kindOf({ ...file, name: "notes.TXT", mimeType: "text/plain" })).toBe("TXT file");
    expect(kindOf({ ...file, name: "notes", mimeType: "text/plain" })).toBe("File");
    expect(copies({ ...file, mimeType: "application/pdf", size: copyLimit })).toBe("file");
    expect(copies({ ...file, mimeType: "application/pdf", size: copyLimit + 1 })).toBeUndefined();
    expect(
      copies({ ...file, mimeType: "application/vnd.google-apps.presentation" }),
    ).toBeUndefined();
    expect([sizeOf(512), sizeOf(1536), sizeOf(25 * 1024 * 1024)]).toEqual([
      "512 B",
      "1.5 KB",
      "25 MB",
    ]);
  });

  it("reads a Sheet's CSV as RFC 4180 writes it, into a table whose cells hold their pipes", () => {
    const csv = 'Name,Note\r\n"Ada, Countess","Said ""hello""\nthen left"\r\nBob,a|b\r\n';
    expect(readCsv(csv)).toEqual([
      ["Name", "Note"],
      ["Ada, Countess", 'Said "hello"\nthen left'],
      ["Bob", "a|b"],
    ]);
    expect(csvTable(csv)).toBe(
      [
        "| Name | Note |",
        "| --- | --- |",
        '| Ada, Countess | Said "hello"<br>then left |',
        "| Bob | a\\|b |",
      ].join("\n"),
    );
    const long = ["n", ...Array.from({ length: 1002 }, (_, at) => String(at))].join("\n");
    const table = csvTable(long).split("\n");
    expect(table).toHaveLength(2 + 1000 + 2);
    expect(table.at(-1)).toBe("The first 1000 of 1002 rows.");
    expect(csvTable("")).toBe("");
  });

  it("names a file as the app names a pasted one, and copies under the link", () => {
    expect(fileName("Q3: plan [draft].pdf")).toBe("Q3- plan -draft-.pdf");
    expect(fileName("..")).toBe("Drive file");
    const url = `https://docs.google.com/document/d/${docId}/edit`;
    expect(placeUnder(`# Ideas\n\n<${url}>\n\nMore.\n`, url, "# Plan\n\n")).toBe(
      `# Ideas\n\n<${url}>\n\n# Plan\n\nMore.\n`,
    );
    expect(placeUnder(`<${url}>`, url, "Copied.")).toBe(`<${url}>\n\nCopied.\n`);
    expect(placeUnder("# Ideas\n", url, "Copied.")).toBe("# Ideas\n\nCopied.\n");
  });
});

describe("Copy into the note", () => {
  async function started(answers: ((request: HttpRequest) => HttpResponse)[], note: string) {
    const fake = fakeReach([drive], answers);
    const files = new Map<string, Uint8Array>();
    let text = note;
    let handler: LinkPreviewHandler | undefined;
    const context = {
      ...fake.reach,
      language: "en",
      linkPreviews: {
        register(id: string, given: LinkPreviewHandler) {
          expect(id).toBe("files");
          handler = given;
          return Promise.resolve({ dispose: () => Promise.resolve() });
        },
      },
      vault: {
        read: () => Promise.resolve(text),
        write(_path: string, next: string) {
          text = next;
          return Promise.resolve();
        },
        writeFile(path: string, bytes: Uint8Array) {
          files.set(path, bytes);
          return Promise.resolve(path);
        },
      },
    } as unknown as PluginContext;
    await plugin.activate(context);
    if (handler === undefined) throw new Error("No handler.");
    return { handler, files, text: () => text, sent: fake.sent };
  }

  const note = { id: "n1", title: "Ideas", path: "Ideas.md" };

  it("puts a Doc's Markdown under its link", async () => {
    const url = `https://docs.google.com/document/d/${docId}/edit`;
    const run = await started(
      [() => ok(doc), () => ({ status: 200, headers: {}, text: "# Plan\n\nShip it.\n" })],
      `# Ideas\n\n${url}\n\nLater.\n`,
    );
    await run.handler.act?.("copy", url, note);
    expect(run.text()).toBe(`# Ideas\n\n${url}\n\n# Plan\n\nShip it.\n\nLater.\n`);
  });

  it("puts a Sheet's first sheet as a table, and a PDF into the vault, embedded", async () => {
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${docId}/edit`;
    const sheet = { ...doc, name: "Budget", mimeType: "application/vnd.google-apps.spreadsheet" };
    const sheets = await started(
      [() => ok(sheet), () => ({ status: 200, headers: {}, text: "Item,Cost\nTea,3\n" })],
      `${sheetUrl}\n`,
    );
    await sheets.handler.act?.("copy", sheetUrl, note);
    expect(sheets.text()).toBe(`${sheetUrl}\n\n| Item | Cost |\n| --- | --- |\n| Tea | 3 |\n`);

    const fileUrl = `https://drive.google.com/file/d/${docId}/view`;
    const pdf = { ...doc, name: "Report.pdf", mimeType: "application/pdf", size: "3" };
    const files = await started(
      [() => ok(pdf), () => ({ status: 200, headers: {}, bytes: new Uint8Array([1, 2, 3]) })],
      `${fileUrl}\n`,
    );
    await files.handler.act?.("copy", fileUrl, note);
    expect([...(files.files.get("attachments/Report.pdf") ?? [])]).toEqual([1, 2, 3]);
    expect(files.text()).toBe(`${fileUrl}\n\n![[attachments/Report.pdf]]\n`);
    // Its card, previewed the same way.
    const card = await (await started([() => ok(pdf)], "")).handler.preview(fileUrl);
    expect(card?.facts).toContainEqual({ name: "Size", value: "3 B" });
  });
});
