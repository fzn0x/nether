// A `github` block's issues and pull requests as a database to
// import: one row each, its number, type, state, repository, author,
// labels, assignees, the day it last changed and its link, which tells the
// row apart when the block is imported again; its body the row's text, with
// GitHub's `#123` and `owner/repo#123` references made links, as GitHub
// shows them. The source names what the block asks for, so the same
// filters import into the same database again.
import type { DatabaseImport, ImportedRow } from "@nether/plugin-api";
import type { BlockAsk, Item } from "./github.ts";

/** What the block's kind of rows is called, for the database's name. */
const kinds = {
  issues: "issues",
  pulls: "pull requests",
  all: "issues and pull requests",
} as const;

/** The address that names what a block asks for, at its web host. */
export function sourceOf(ask: BlockAsk, host: string): string {
  if (ask.query !== undefined) {
    return `https://${host}/search?${new URLSearchParams({ q: ask.query, type: "issues" }).toString()}`;
  }
  const params = new URLSearchParams({ state: ask.state, type: ask.type });
  if (ask.labels.length > 0) params.set("labels", [...ask.labels].sort().join(","));
  return `https://${host}/${ask.repo ?? ""}/issues?${params.toString()}`;
}

const reference = /(^|[\s([{])(?:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))?#(\d+)\b/g;

/** A line's text outside code spans with its references made links. */
function linked(line: string, host: string, repo: string): string {
  return line
    .split(/(`+[^`]*`+)/)
    .map((part, at) =>
      at % 2 === 1
        ? part
        : part.replace(
            reference,
            (_, before: string, other: string | undefined, number: string) => {
              const target = other ?? repo;
              const label = other === undefined ? `#${number}` : `${other}#${number}`;
              return `${before}[${label}](https://${host}/${target}/issues/${number})`;
            },
          ),
    )
    .join("");
}

/**
 * An issue's body as a row's Markdown: line endings as `\n`, and its
 * references made links, but not in code blocks or code spans.
 */
export function bodyMarkdown(body: string, host: string, repo: string): string {
  let fence: string | undefined;
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const opens = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence !== undefined) {
        if (opens?.startsWith(fence.charAt(0)) === true && opens.length >= fence.length) {
          fence = undefined;
        }
        return line;
      }
      if (opens !== undefined) {
        fence = opens;
        return line;
      }
      return linked(line, host, repo);
    })
    .join("\n")
    .trim();
}

function rowOf(item: Item, host: string): ImportedRow {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(item.updated)?.[0];
  return {
    title: item.title,
    values: {
      number: item.number,
      type: item.kind === "pull" ? "pull request" : "issue",
      state: item.state,
      repo: item.repo,
      author: item.author,
      labels: [...item.labels],
      assignees: [...item.assignees],
      ...(day === undefined ? {} : { updated: day }),
      url: item.url,
    },
    text: bodyMarkdown(item.body ?? "", host, item.repo),
  };
}

/** The database a block's items import as, at the connection's web host. */
export function databaseFor(ask: BlockAsk, host: string, items: readonly Item[]): DatabaseImport {
  return {
    name:
      ask.query === undefined
        ? `${ask.repo ?? ""} ${kinds[ask.type]}`
        : `GitHub search ${ask.query}`,
    source: sourceOf(ask, host),
    match: "url",
    properties: [
      { key: "number", type: "number" },
      { key: "type", type: "select", options: ["issue", "pull request"] },
      { key: "state", type: "select", options: ["open", "closed", "merged", "draft"] },
      { key: "repo", type: "text" },
      { key: "author", type: "text" },
      { key: "labels", type: "multiSelect" },
      { key: "assignees", type: "multiSelect" },
      { key: "updated", type: "date" },
      { key: "url", type: "url" },
    ],
    rows: items.map((item) => rowOf(item, host)),
  };
}
