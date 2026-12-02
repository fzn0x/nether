// What the GitHub plugin shows: a link's card, in plain fields
// the app draws; a `github` block's issues and pull requests as a table,
// each a link to its page at the web host, which the app's cleaning keeps
// for its connections; and a line a card's action writes into a note. Its
// words are its own, in English for now, as the app's are.
import type { LinkPreviewCard } from "@nether/plugin-api";
import type { Item } from "./github.ts";

export const words = {
  author: "Author",
  labels: "Labels",
  assignees: "Assignees",
  changed: "Changed",
  copy: "Copy into the note",
  importAction: "Import as database",
  number: "Number",
  title: "Title",
  state: "State",
  none: "Nothing matches.",
  noConnection: "No GitHub connection reaches {host}. Add one in Settings, Connections.",
  updated: "Updated at {time}",
  failed: "GitHub could not be read: {reason}",
  states: { open: "open", closed: "closed", merged: "merged", draft: "draft" },
} as const;

export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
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

/** An issue's or a pull request's card. */
export function cardOf(item: Item, language: string): LinkPreviewCard {
  const facts = [
    ...(item.author === "" ? [] : [{ name: words.author, value: item.author }]),
    ...(item.labels.length === 0 ? [] : [{ name: words.labels, value: item.labels.join(", ") }]),
    ...(item.assignees.length === 0
      ? []
      : [{ name: words.assignees, value: item.assignees.join(", ") }]),
    ...(item.updated === "" ? [] : [{ name: words.changed, value: dayOf(item.updated, language) }]),
  ];
  return {
    title: `#${String(item.number)} ${item.title}`,
    site: item.repo,
    state: words.states[item.state],
    facts,
    actions: [{ id: "copy", name: words.copy }],
  };
}

/** Characters a list item's text would read as Markdown. */
function plain(text: string): string {
  return text.replace(/\s+/g, " ").replace(/([\\`*_[\]<>#|])/g, "\\$1");
}

/** The line a card's action writes into a note: `- [fzn0x/nether#12](…) Crash on start (open)`. */
export function itemLine(item: Item): string {
  return `- [${plain(item.repo)}#${String(item.number)}](${item.url}) ${plain(item.title)} (${words.states[item.state]})`;
}

function escape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A block's items as a table, each number and title a link, with when they were read. */
export function tableHtml(
  items: readonly Item[],
  language: string,
  read: { readonly at: number; readonly failed?: string } | undefined,
): string {
  const status: string[] = [];
  if (read?.failed !== undefined) {
    status.push(`<p><small>${escape(fill(words.failed, { reason: read.failed }))}</small></p>`);
  }
  if (read !== undefined && read.at > 0) {
    const time = new Date(read.at).toTimeString().slice(0, 5);
    status.push(`<p><small>${escape(fill(words.updated, { time }))}</small></p>`);
  }
  if (items.length === 0) return `<p>${escape(words.none)}</p>${status.join("")}`;
  const rows = items.map((item) => {
    const link = escape(item.url);
    return (
      "<tr>" +
      `<td><a href="${link}">#${String(item.number)}</a></td>` +
      `<td><a href="${link}">${escape(item.title)}</a></td>` +
      `<td>${escape(words.states[item.state])}</td>` +
      `<td>${escape(item.labels.join(", "))}</td>` +
      `<td>${escape(item.assignees.join(", "))}</td>` +
      `<td>${escape(item.updated === "" ? "" : dayOf(item.updated, language))}</td>` +
      "</tr>"
    );
  });
  const head = [
    words.number,
    words.title,
    words.state,
    words.labels,
    words.assignees,
    words.changed,
  ]
    .map((name) => `<th>${escape(name)}</th>`)
    .join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>${status.join("")}`;
}
