// What the Google Drive plugin shows and writes (ADR 0090): a link's card,
// in plain fields the app draws, with the file's name, its kind, its owner
// and when it changed; a Sheet's CSV as a Markdown table; a file's name in
// the vault, cleaned as the app cleans a pasted file's; and what a card's
// action copies, placed under the line that holds the link, which stays
// above it. Its words are its own, in English for now, as the app's are.
import type { LinkPreviewCard } from "@nether/plugin-api";
import { type DriveFile, copyLimit, googleKinds, isGoogleKind } from "./drive.ts";

export const words = {
  site: "Google Drive",
  kind: "Kind",
  owner: "Owner",
  changed: "Changed",
  size: "Size",
  copy: "Copy into the note",
  doc: "Google Doc",
  sheet: "Google Sheet",
  slides: "Google Slides",
  form: "Google Form",
  drawing: "Google Drawing",
  folder: "Folder",
  pdf: "PDF",
  image: "Image",
  video: "Video",
  audio: "Audio",
  file: "File",
  fileOf: "{type} file",
  rowsCut: "The first {shown} of {all} rows.",
} as const;

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** A file's kind, in the plugin's words. */
export function kindOf(file: DriveFile): string {
  const type = file.mimeType;
  const google: Readonly<Record<string, string>> = {
    [googleKinds.document]: words.doc,
    [googleKinds.spreadsheet]: words.sheet,
    [googleKinds.folder]: words.folder,
    "application/vnd.google-apps.presentation": words.slides,
    "application/vnd.google-apps.form": words.form,
    "application/vnd.google-apps.drawing": words.drawing,
  };
  const known = google[type];
  if (known !== undefined) return known;
  if (type === "application/pdf") return words.pdf;
  if (type.startsWith("image/")) return words.image;
  if (type.startsWith("video/")) return words.video;
  if (type.startsWith("audio/")) return words.audio;
  const dot = file.name.lastIndexOf(".");
  const extension = dot > 0 ? file.name.slice(dot + 1) : "";
  return /^[A-Za-z0-9]{1,8}$/.test(extension)
    ? fill(words.fileOf, { type: extension.toUpperCase() })
    : words.file;
}

/** A day as the app's language writes it, as `Nov 17, 2026` in English; the text itself when it is no date. */
export function dayOf(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const format = (tag: string) =>
    new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric" }).format(date);
  try {
    return format(language);
  } catch {
    return format("en");
  }
}

/** A size in bytes as people read it, as `1.2 MB`. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit] ?? "TB"}`;
}

/** What **Copy into the note** copies of a file: a Doc, a Sheet's first sheet, or a file of up to 20 MB. */
export function copies(file: DriveFile): "doc" | "sheet" | "file" | undefined {
  if (file.mimeType === googleKinds.document) return "doc";
  if (file.mimeType === googleKinds.spreadsheet) return "sheet";
  if (isGoogleKind(file)) return undefined;
  return file.size === undefined || file.size <= copyLimit ? "file" : undefined;
}

/** A file's card. */
export function cardOf(file: DriveFile, language: string): LinkPreviewCard {
  const facts = [
    { name: words.kind, value: kindOf(file) },
    ...(file.owner === "" ? [] : [{ name: words.owner, value: file.owner }]),
    ...(file.modified === ""
      ? []
      : [{ name: words.changed, value: dayOf(file.modified, language) }]),
    ...(file.size === undefined ? [] : [{ name: words.size, value: sizeOf(file.size) }]),
  ];
  return {
    title: file.name,
    site: words.site,
    facts,
    ...(copies(file) === undefined ? {} : { actions: [{ id: "copy", name: words.copy }] }),
  };
}

/** A CSV's rows, as RFC 4180 writes them: quoted cells, doubled quotes, and line breaks in quotes. */
export function readCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < csv.length; at++) {
    const char = csv[at] ?? "";
    if (quoted) {
      if (char === '"' && csv[at + 1] === '"') {
        cell += '"';
        at++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && csv[at + 1] === "\n") at++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The most rows a Sheet's table holds in a note. */
export const tableRows = 1000;

/** A cell as a Markdown table holds it: its pipes escaped, its line breaks as `<br>`. */
function tableCell(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}

/** A Sheet's CSV as a Markdown table, its first row the heading, its rows cut at 1000. */
export function csvTable(csv: string): string {
  const rows = readCsv(csv).filter((row) => row.some((cell) => cell.trim() !== ""));
  const [head, ...body] = rows;
  if (head === undefined) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const line = (row: readonly string[]) =>
    `| ${Array.from({ length: width }, (_, at) => tableCell(row[at] ?? "")).join(" | ")} |`;
  const shown = body.slice(0, tableRows);
  const lines = [line(head), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`];
  lines.push(...shown.map(line));
  if (body.length > shown.length) {
    lines.push("", fill(words.rowsCut, { shown: String(shown.length), all: String(body.length) }));
  }
  return lines.join("\n");
}

/** A file's name in the vault: its own, without what file systems and wiki links cannot hold, as the app names a pasted file. */
export function fileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|#^[\]]/g, "-")
    .replace(/^[.\s]+/, "")
    .trim();
  return safe === "" ? "Drive file" : safe;
}

/**
 * A note's text with what was copied under the line that holds the link,
 * which stays above it; at the end when the link is not found.
 */
export function placeUnder(note: string, url: string, copied: string): string {
  const block = copied.replace(/\s+$/, "");
  const at = note.indexOf(url);
  if (at < 0) {
    const gap = note === "" || note.endsWith("\n\n") ? "" : note.endsWith("\n") ? "\n" : "\n\n";
    return `${note}${gap}${block}\n`;
  }
  const lineEnd = note.indexOf("\n", at);
  const before = lineEnd < 0 ? note : note.slice(0, lineEnd);
  const after = lineEnd < 0 ? "" : note.slice(lineEnd + 1);
  return `${before}\n\n${block}\n${after === "" ? "" : `\n${after.replace(/^\n+/, "")}`}`;
}
