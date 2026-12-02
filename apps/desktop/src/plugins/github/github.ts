// What the GitHub plugin reads of GitHub: an issue or a pull
// request a link names, by `GET /repos/{owner}/{repo}/issues/{number}` and
// `/pulls/{number}`; a repository's issues and pull requests, by `GET
// /repos/{owner}/{repo}/issues`; or a search, by `GET /search/issues`. Each
// through the app, with a GitHub connection whose web host is the link's,
// as github.com or an Enterprise Server's. Nether only reads.
import type { Connection, HttpResponse, PluginContext } from "@nether/plugin-api";

/** What the plugin reaches: its connections, requests through the app, and its store. */
export type Reach = Pick<PluginContext, "connections" | "http" | "store">;

/** The headers GitHub's REST API asks for. */
export const githubHeaders: Readonly<Record<string, string>> = {
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  "user-agent": "Nether",
};

export const githubWords = {
  notFound: "GitHub has no {what}, or the connection may not read it.",
  refused: "GitHub refused the connection's token.",
  limited: "GitHub's limit of requests is spent, until {time}.",
  answered: "GitHub answered {status}.",
  notJson: "GitHub's answer does not read.",
} as const;

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** An issue or a pull request a link names. */
export interface IssueLink {
  /** Its web host, as `github.com`. */
  readonly host: string;
  readonly owner: string;
  readonly repo: string;
  readonly kind: "issue" | "pull";
  readonly number: number;
}

const namePattern = /^[A-Za-z0-9_.-]+$/;

/** The issue or pull request a link is to: `https://<host>/<owner>/<repo>/(issues|pull)/<number>`. */
export function readLink(url: string): IssueLink | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:") return undefined;
  const [owner = "", repo = "", kind = "", number = "", ...rest] = parsed.pathname
    .split("/")
    .filter((part) => part !== "");
  // A pull request's own pages, as its files, are the pull request's too.
  const pullPage = kind === "pull" && (rest.length === 0 || rest.length === 1);
  if (
    !namePattern.test(owner) ||
    !namePattern.test(repo) ||
    !/^[1-9]\d*$/.test(number) ||
    !((kind === "issues" && rest.length === 0) || pullPage)
  ) {
    return undefined;
  }
  return {
    host: parsed.host.toLowerCase(),
    owner,
    repo,
    kind: kind === "pull" ? "pull" : "issue",
    number: Number(number),
  };
}

/** The GitHub connection for a web host, as `github.com`; the first one when no host is named. */
export async function connectionFor(reach: Reach, host?: string): Promise<Connection | undefined> {
  const github = (await reach.connections.list()).filter((each) => each.service === "github");
  if (host === undefined) {
    return github.find((each) => each.web === "github.com") ?? github[0];
  }
  return github.find((each) => each.web?.toLowerCase() === host.toLowerCase());
}

/** What the plugin shows of an issue or a pull request. */
export interface Item {
  readonly number: number;
  readonly title: string;
  readonly kind: "issue" | "pull";
  readonly state: "open" | "closed" | "merged" | "draft";
  /** Its page, at the web host. */
  readonly url: string;
  /** As `fzn0x/nether`. */
  readonly repo: string;
  readonly author: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  /** When it last changed, as an ISO date. */
  readonly updated: string;
  /** Its body, as GitHub's Markdown, when the answer had one; never kept on the device. */
  readonly body?: string;
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The names in a list of objects, as labels' or assignees' logins. */
function names(value: unknown, key: string): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((each: unknown) => {
    const name = text(record(each)[key]);
    return name === "" ? [] : [name];
  });
}

/** A repository's name from its API address or its page, as `fzn0x/nether`. */
function repoOf(item: Readonly<Record<string, unknown>>, page: string): string {
  const api = /\/repos\/([^/]+\/[^/]+)$/.exec(text(item.repository_url))?.[1];
  if (api !== undefined) return api;
  const [owner = "", repo = ""] = new URL(page).pathname.split("/").filter((part) => part !== "");
  return `${owner}/${repo}`;
}

/** An issue or a pull request as GitHub's REST API gives it; none when it does not read. */
export function readItem(value: unknown): Item | undefined {
  const item = record(value);
  const number = item.number;
  const title = text(item.title);
  const url = text(item.html_url);
  if (typeof number !== "number" || title === "" || !url.startsWith("https://")) return undefined;
  // The issues API gives a pull request with a `pull_request`; the pulls API gives its own fields.
  const pull =
    item.pull_request !== undefined || item.merged_at !== undefined || /\/pull\/\d+/.test(url);
  const merged = text(item.merged_at) !== "" || text(record(item.pull_request).merged_at) !== "";
  const state: Item["state"] = merged
    ? "merged"
    : item.state === "closed"
      ? "closed"
      : pull && item.draft === true
        ? "draft"
        : "open";
  return {
    number,
    title,
    kind: pull ? "pull" : "issue",
    state,
    url,
    repo: repoOf(item, url),
    author: text(record(item.user).login),
    labels: names(item.labels, "name"),
    assignees: names(item.assignees, "login"),
    updated: text(item.updated_at),
    ...(typeof item.body === "string" && item.body !== "" ? { body: item.body } : {}),
  };
}

/** Why an answer is no success, in the plugin's words; none for a success. */
function problemOf(answer: HttpResponse, what: string): Error | undefined {
  if (answer.status >= 200 && answer.status < 300) return undefined;
  if (answer.status === 404) return new Error(fill(githubWords.notFound, { what }));
  if (answer.status === 401) return new Error(githubWords.refused);
  if (
    (answer.status === 403 || answer.status === 429) &&
    answer.headers["x-ratelimit-remaining"] === "0"
  ) {
    const reset = Number(answer.headers["x-ratelimit-reset"] ?? "");
    const time = Number.isFinite(reset)
      ? new Date(reset * 1000).toTimeString().slice(0, 5)
      : "later";
    return new Error(fill(githubWords.limited, { time }));
  }
  return new Error(fill(githubWords.answered, { status: String(answer.status) }));
}

function json(answer: HttpResponse): unknown {
  try {
    return JSON.parse(answer.text ?? "");
  } catch {
    throw new Error(githubWords.notJson);
  }
}

async function get(
  reach: Reach,
  connection: Connection,
  url: string,
  what: string,
): Promise<unknown> {
  const answer = await reach.http.fetch({ connection: connection.id, url, headers: githubHeaders });
  const problem = problemOf(answer, what);
  if (problem !== undefined) throw problem;
  return json(answer);
}

/** The issue or pull request a link names. */
export async function fetchItem(
  reach: Reach,
  connection: Connection,
  link: IssueLink,
): Promise<Item> {
  const path = `repos/${link.owner}/${link.repo}/${link.kind === "pull" ? "pulls" : "issues"}/${String(link.number)}`;
  const what = `${link.kind === "pull" ? "pull request" : "issue"} ${link.owner}/${link.repo}#${String(link.number)}`;
  const item = readItem(await get(reach, connection, path, what));
  if (item === undefined) throw new Error(githubWords.notJson);
  return item;
}

/** What a `github` block asks for. */
export interface BlockAsk {
  /** As `fzn0x/nether`; none for a search. */
  readonly repo?: string;
  readonly state: "open" | "closed" | "all";
  readonly labels: readonly string[];
  readonly type: "issues" | "pulls" | "all";
  readonly limit: number;
  /** GitHub's search syntax, in place of a repository. */
  readonly query?: string;
  /** The connection's web host, for an Enterprise Server's; github.com's unless it says. */
  readonly host?: string;
}

export const blockWords = {
  badRepo: "repo is not a repository, as owner/name.",
  noRepo: "Say a repo, as owner/name, or a query.",
  badState: "state is not open, closed or all.",
  badType: "type is not issues, pulls or all.",
  badLimit: "limit is not a number from 1 to 100.",
  badKey: "{key} is not one of repo, state, labels, type, limit, query and host.",
} as const;

/** Reads a block's `key: value` lines, or says what is wrong with them. */
export function readBlock(source: string): BlockAsk | { readonly error: string } {
  let repo: string | undefined;
  let state: BlockAsk["state"] = "open";
  let labels: string[] = [];
  let type: BlockAsk["type"] = "all";
  let limit = 20;
  let query: string | undefined;
  let host: string | undefined;
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf(":");
    const key = (at < 0 ? trimmed : trimmed.slice(0, at)).trim().toLowerCase();
    const value = at < 0 ? "" : trimmed.slice(at + 1).trim();
    if (key === "repo") {
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) return { error: blockWords.badRepo };
      repo = value;
    } else if (key === "state") {
      if (value !== "open" && value !== "closed" && value !== "all") {
        return { error: blockWords.badState };
      }
      state = value;
    } else if (key === "labels") {
      labels = value
        .split(",")
        .map((label) => label.trim())
        .filter((label) => label !== "");
    } else if (key === "type") {
      if (value !== "issues" && value !== "pulls" && value !== "all") {
        return { error: blockWords.badType };
      }
      type = value;
    } else if (key === "limit") {
      const count = Number(value);
      if (!Number.isInteger(count) || count < 1 || count > 100)
        return { error: blockWords.badLimit };
      limit = count;
    } else if (key === "query") {
      query = value === "" ? undefined : value;
    } else if (key === "host") {
      host = value.toLowerCase();
    } else {
      return { error: fill(blockWords.badKey, { key }) };
    }
  }
  if (repo === undefined && query === undefined) return { error: blockWords.noRepo };
  return {
    state,
    labels,
    type,
    limit,
    ...(repo === undefined ? {} : { repo }),
    ...(query === undefined ? {} : { query }),
    ...(host === undefined ? {} : { host }),
  };
}

/** The issues and pull requests a block asks for, newest changed first, as GitHub lists them. */
export async function listItems(
  reach: Reach,
  connection: Connection,
  ask: BlockAsk,
): Promise<Item[]> {
  if (ask.query !== undefined) {
    const params = new URLSearchParams({ q: ask.query, per_page: String(ask.limit) });
    const found = record(
      await get(reach, connection, `search/issues?${params.toString()}`, "such search"),
    );
    return (Array.isArray(found.items) ? found.items : []).flatMap((each: unknown) => {
      const item = readItem(each);
      return item === undefined ? [] : [item];
    });
  }
  const params = new URLSearchParams({
    state: ask.state,
    sort: "updated",
    // A kind alone is picked from a longer page, as the issues list holds both.
    per_page: String(ask.type === "all" ? ask.limit : 100),
  });
  if (ask.labels.length > 0) params.set("labels", ask.labels.join(","));
  const repo = ask.repo ?? "";
  const listed = await get(
    reach,
    connection,
    `repos/${repo}/issues?${params.toString()}`,
    `repository ${repo}`,
  );
  return (Array.isArray(listed) ? listed : [])
    .flatMap((each: unknown) => {
      const item = readItem(each);
      return item === undefined ? [] : [item];
    })
    .filter((item) => ask.type === "all" || (ask.type === "pulls") === (item.kind === "pull"))
    .slice(0, ask.limit);
}
