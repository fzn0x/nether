// The GitHub plugin on answers shaped as the examples of
// GitHub's published OpenAPI description: an issue, a pull request open,
// a draft and merged, a repository's issues list holding both, a search,
// a refused token and a spent rate limit; links to github.com and to an
// Enterprise Server's web host; a block kept for offline; a card's
// action writing a line into its note; and a block imported as a database.
import type {
  Connection,
  DatabaseImport,
  HttpRequest,
  HttpResponse,
  Json,
} from "@nether/plugin-api";
import { describe, expect, it } from "vitest";
import {
  type Reach,
  connectionFor,
  fetchItem,
  listItems,
  readBlock,
  readItem,
  readLink,
} from "../src/plugins/github/github.ts";
import {
  blockOutput,
  importBlock,
  keptBlocks,
  readKeptBlocks,
} from "../src/plugins/github/main.ts";
import { bodyMarkdown, sourceOf } from "../src/plugins/github/rows.ts";
import { cardOf, itemLine, tableHtml } from "../src/plugins/github/view.ts";

const github: Connection = {
  id: "g1",
  service: "github",
  name: "GitHub (octocat)",
  account: "octocat",
  address: "https://api.github.com/",
  web: "github.com",
  where: "device",
};

const enterprise: Connection = {
  ...github,
  id: "g2",
  name: "Work",
  address: "https://github.example.org/api/v3/",
  web: "github.example.org",
};

/** An issue, as GET /repos/{owner}/{repo}/issues/{number} gives one. */
const issue = {
  id: 1,
  number: 1347,
  state: "open",
  title: "Found a bug",
  html_url: "https://github.com/octocat/Hello-World/issues/1347",
  repository_url: "https://api.github.com/repos/octocat/Hello-World",
  user: { login: "octocat" },
  labels: [{ name: "bug" }],
  assignees: [{ login: "octocat" }, { login: "hubot" }],
  updated_at: "2011-04-22T13:33:48Z",
  body: "I'm having a problem with this.",
};

/** A pull request, as GET /repos/{owner}/{repo}/pulls/{number} gives one. */
const pull = {
  number: 1347,
  state: "open",
  title: "Amazing new feature",
  html_url: "https://github.com/octocat/Hello-World/pull/1347",
  user: { login: "octocat" },
  labels: [],
  assignees: [],
  draft: false,
  merged_at: null,
  updated_at: "2011-01-26T19:01:12Z",
};

const ok = (body: unknown, headers: Record<string, string> = {}): HttpResponse => ({
  status: 200,
  headers,
  text: JSON.stringify(body),
});

function fakeReach(connections: Connection[], answers: ((request: HttpRequest) => HttpResponse)[]) {
  const kept = new Map<string, Json>();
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
        if (answer === undefined)
          return Promise.reject(new Error("api.github.com could not be reached."));
        return Promise.resolve(answer(request));
      },
    },
    store: {
      get: (key) => Promise.resolve(kept.get(key)),
      set(key, value) {
        kept.set(key, value);
        return Promise.resolve();
      },
      delete(key) {
        kept.delete(key);
        return Promise.resolve();
      },
      keys: () => Promise.resolve([...kept.keys()]),
    },
  };
  return { reach, sent, kept };
}

describe("links", () => {
  it("read an issue's or a pull request's link, at any host, and nothing else", () => {
    expect(readLink("https://github.com/octocat/Hello-World/issues/1347")).toEqual({
      host: "github.com",
      owner: "octocat",
      repo: "Hello-World",
      kind: "issue",
      number: 1347,
    });
    expect(readLink("https://GitHub.example.org/o/r/pull/2/files?x=1#y")?.kind).toBe("pull");
    expect(readLink("https://github.com/o/r/pull/2")?.host).toBe("github.com");
    for (const other of [
      "http://github.com/o/r/issues/1",
      "https://github.com/o/r",
      "https://github.com/o/r/issues",
      "https://github.com/o/r/issues/0",
      "https://github.com/o/r/issues/1/comments",
      "https://github.com/o/r/pull/1/files/more",
      "https://github.com/o/r/discussions/1",
      "not a link",
    ]) {
      expect(readLink(other), other).toBeUndefined();
    }
  });

  it("are read through the connection of their host", async () => {
    const { reach } = fakeReach([enterprise, github], []);
    expect((await connectionFor(reach, "github.com"))?.id).toBe("g1");
    expect((await connectionFor(reach, "GitHub.example.org"))?.id).toBe("g2");
    expect(await connectionFor(reach, "gitlab.com")).toBeUndefined();
    expect((await connectionFor(reach))?.id).toBe("g1");
    expect((await connectionFor(fakeReach([enterprise], []).reach))?.id).toBe("g2");
  });
});

describe("issues and pull requests", () => {
  it("read as GitHub gives them: open, closed, draft and merged, with their facts", () => {
    expect(readItem(issue)).toEqual({
      number: 1347,
      title: "Found a bug",
      kind: "issue",
      state: "open",
      url: issue.html_url,
      repo: "octocat/Hello-World",
      author: "octocat",
      labels: ["bug"],
      assignees: ["octocat", "hubot"],
      updated: "2011-04-22T13:33:48Z",
      body: "I'm having a problem with this.",
    });
    // A pull request with no body has none.
    expect(readItem(pull)?.body).toBeUndefined();
    expect(readItem(pull)).toMatchObject({
      kind: "pull",
      state: "open",
      repo: "octocat/Hello-World",
    });
    expect(readItem({ ...pull, draft: true })?.state).toBe("draft");
    expect(readItem({ ...pull, state: "closed", merged_at: "2011-01-26T19:01:12Z" })?.state).toBe(
      "merged",
    );
    expect(readItem({ ...issue, state: "closed" })?.state).toBe("closed");
    // The issues list gives a pull request with its pull_request, merged or not.
    expect(
      readItem({
        ...issue,
        pull_request: { merged_at: "2011-01-26T19:01:12Z" },
        html_url: pull.html_url,
      })?.state,
    ).toBe("merged");
    expect(readItem({ number: 1 })).toBeUndefined();
    expect(readItem("odd")).toBeUndefined();
  });

  it("are asked of the API under the connection's address, with GitHub's headers", async () => {
    const { reach, sent } = fakeReach([github], [() => ok(issue), () => ok(pull)]);
    const link = readLink(issue.html_url);
    if (link === undefined) throw new Error("No link.");
    expect((await fetchItem(reach, github, link)).title).toBe("Found a bug");
    const pullLink = readLink(pull.html_url);
    if (pullLink === undefined) throw new Error("No link.");
    expect((await fetchItem(reach, github, pullLink)).kind).toBe("pull");
    expect(sent.map((each) => each.url)).toEqual([
      "repos/octocat/Hello-World/issues/1347",
      "repos/octocat/Hello-World/pulls/1347",
    ]);
    expect(sent[0]?.headers).toMatchObject({
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    });
  });

  it("say why GitHub would not: none there, a token refused, a limit spent, an odd answer", async () => {
    const link = readLink(issue.html_url);
    if (link === undefined) throw new Error("No link.");
    const failing = (answer: HttpResponse) =>
      fetchItem(fakeReach([github], [() => answer]).reach, github, link);
    await expect(failing({ status: 404, headers: {}, text: "{}" })).rejects.toThrow(
      "GitHub has no issue octocat/Hello-World#1347, or the connection may not read it.",
    );
    await expect(failing({ status: 401, headers: {}, text: "{}" })).rejects.toThrow(
      "GitHub refused the connection's token.",
    );
    await expect(
      failing({
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" },
        text: "{}",
      }),
    ).rejects.toThrow("GitHub's limit of requests is spent, until");
    await expect(failing({ status: 500, headers: {}, text: "" })).rejects.toThrow(
      "GitHub answered 500.",
    );
    await expect(failing({ status: 200, headers: {}, text: "<html>" })).rejects.toThrow(
      "GitHub's answer does not read.",
    );
    await expect(failing(ok({ number: 1 }))).rejects.toThrow("GitHub's answer does not read.");
  });
});

describe("a github block", () => {
  it("reads its keys, and says what is wrong with them", () => {
    expect(
      readBlock("repo: octocat/Hello-World\nstate: all\nlabels: bug, ui\ntype: pulls\nlimit: 5"),
    ).toEqual({
      repo: "octocat/Hello-World",
      state: "all",
      labels: ["bug", "ui"],
      type: "pulls",
      limit: 5,
    });
    expect(readBlock("query: is:open author:octocat\nhost: GitHub.example.org")).toEqual({
      query: "is:open author:octocat",
      host: "github.example.org",
      state: "open",
      labels: [],
      type: "all",
      limit: 20,
    });
    expect(readBlock("# A comment\n\nrepo: a/b")).toMatchObject({ repo: "a/b" });
    for (const [source, problem] of [
      ["repo: nope", "repo is not a repository"],
      ["", "Say a repo"],
      ["repo: a/b\nstate: maybe", "state is not open"],
      ["repo: a/b\ntype: commits", "type is not issues"],
      ["repo: a/b\nlimit: 500", "limit is not a number"],
      ["repo: a/b\nowner: me", "owner is not one of"],
    ] as const) {
      const read = readBlock(source);
      expect("error" in read ? read.error : "", source).toContain(problem);
    }
  });

  it("lists a repository's issues and pull requests, by kind, and a search", async () => {
    const both = [issue, { ...issue, number: 2, pull_request: {}, html_url: pull.html_url }];
    const { reach, sent } = fakeReach(
      [github],
      [() => ok(both), () => ok(both), () => ok({ total_count: 1, items: [issue] })],
    );
    expect(
      (
        await listItems(reach, github, {
          repo: "o/r",
          state: "open",
          labels: ["bug"],
          type: "all",
          limit: 20,
        })
      ).map((each) => each.kind),
    ).toEqual(["issue", "pull"]);
    expect(
      (
        await listItems(reach, github, {
          repo: "o/r",
          state: "closed",
          labels: [],
          type: "pulls",
          limit: 20,
        })
      ).map((each) => each.number),
    ).toEqual([2]);
    expect(
      await listItems(reach, github, {
        query: "is:open",
        state: "open",
        labels: [],
        type: "all",
        limit: 7,
      }),
    ).toHaveLength(1);
    expect(sent.map((each) => each.url)).toEqual([
      "repos/o/r/issues?state=open&sort=updated&per_page=20&labels=bug",
      "repos/o/r/issues?state=closed&sort=updated&per_page=100",
      "search/issues?q=is%3Aopen&per_page=7",
    ]);
  });

  it("draws a table of links, keeps the answer, and shows it with why when GitHub is away", async () => {
    const { reach, kept } = fakeReach([github], [() => ok([issue])]);
    const source = "repo: octocat/Hello-World";
    const now = new Date(2026, 10, 17, 9, 30).getTime();
    const drawn = await blockOutput(reach, source, "en", now);
    if (!("html" in drawn)) throw new Error(drawn.error);
    expect(drawn.html).toContain(`<a href="${issue.html_url}">#1347</a>`);
    expect(drawn.html).toContain("Updated at 09:30");
    const away = await blockOutput(reach, source, "en", now + 60_000);
    if (!("html" in away)) throw new Error(away.error);
    expect(away.html).toContain("Found a bug");
    expect(away.html).toContain("GitHub could not be read: api.github.com could not be reached.");
    expect(away.html).toContain("Updated at 09:30");
    expect(readKeptBlocks(kept.get("blocks")).size).toBe(1);
    expect(await blockOutput(reach, "repo: nope", "en")).toEqual({
      error: "repo is not a repository, as owner/name.",
    });
    expect(await blockOutput(fakeReach([], []).reach, source, "en")).toEqual({
      error: "No GitHub connection reaches github.com. Add one in Settings, Connections.",
    });
  });

  it("offers Import as database on GitHub's answer only, and keeps no bodies", async () => {
    const { reach, kept } = fakeReach([github], [() => ok([issue])]);
    const drawn = await blockOutput(reach, "repo: octocat/Hello-World", "en");
    expect("actions" in drawn ? drawn.actions : undefined).toEqual([
      { id: "import", name: "Import as database" },
    ]);
    expect(JSON.stringify(kept.get("blocks"))).not.toContain("problem");
    // From what was kept, while GitHub is away, nothing is offered.
    const away = await blockOutput(reach, "repo: octocat/Hello-World", "en");
    expect("actions" in away ? away.actions : undefined).toBeUndefined();
  });

  it("imports what it lists as a database, its rows found again by their links", async () => {
    const merged = {
      ...pull,
      number: 1348,
      html_url: "https://github.com/octocat/Hello-World/pull/1348",
      pull_request: { merged_at: "2011-01-27T10:00:00Z" },
      body: "Fixes #1347, and octocat/Spoon-Knife#3 too.",
    };
    const { reach, sent } = fakeReach([github], [() => ok([issue, merged])]);
    const asked: DatabaseImport[] = [];
    await importBlock(
      reach,
      {
        importDatabase(database) {
          asked.push(database);
          return Promise.resolve({ path: "x.md", made: 2, changed: 0 });
        },
      },
      "repo: octocat/Hello-World\nstate: all\nlabels: bug, docs",
    );
    expect(sent[0]?.url).toBe(
      "repos/octocat/Hello-World/issues?state=all&sort=updated&per_page=20&labels=bug%2Cdocs",
    );
    const [database] = asked;
    expect(database?.name).toBe("octocat/Hello-World issues and pull requests");
    expect(database?.source).toBe(
      "https://github.com/octocat/Hello-World/issues?state=all&type=all&labels=bug%2Cdocs",
    );
    expect(database?.match).toBe("url");
    expect(database?.properties.map((property) => property.key)).toEqual([
      "number",
      "type",
      "state",
      "repo",
      "author",
      "labels",
      "assignees",
      "updated",
      "url",
    ]);
    expect(database?.rows).toEqual([
      {
        title: "Found a bug",
        values: {
          number: 1347,
          type: "issue",
          state: "open",
          repo: "octocat/Hello-World",
          author: "octocat",
          labels: ["bug"],
          assignees: ["octocat", "hubot"],
          updated: "2011-04-22",
          url: "https://github.com/octocat/Hello-World/issues/1347",
        },
        text: "I'm having a problem with this.",
      },
      {
        title: "Amazing new feature",
        values: {
          number: 1348,
          type: "pull request",
          state: "merged",
          repo: "octocat/Hello-World",
          author: "octocat",
          labels: [],
          assignees: [],
          updated: "2011-01-26",
          url: "https://github.com/octocat/Hello-World/pull/1348",
        },
        text:
          "Fixes [#1347](https://github.com/octocat/Hello-World/issues/1347), and " +
          "[octocat/Spoon-Knife#3](https://github.com/octocat/Spoon-Knife/issues/3) too.",
      },
    ]);
    const none = { importDatabase: () => Promise.reject(new Error("Not asked.")) };
    await expect(importBlock(reach, none, "repo: nope")).rejects.toThrow(
      "repo is not a repository, as owner/name.",
    );
    await expect(importBlock(fakeReach([], []).reach, none, "repo: o/r")).rejects.toThrow(
      "No GitHub connection reaches github.com.",
    );
  });

  it("names a block's source by its filters, and a search by its query", () => {
    const ask = { state: "open", labels: ["ui", "bug"], type: "issues", limit: 5 } as const;
    expect(sourceOf({ ...ask, repo: "o/r" }, "github.example.org")).toBe(
      "https://github.example.org/o/r/issues?state=open&type=issues&labels=bug%2Cui",
    );
    expect(sourceOf({ ...ask, query: "is:open author:me" }, "github.com")).toBe(
      "https://github.com/search?q=is%3Aopen+author%3Ame&type=issues",
    );
  });

  it("makes a body's references links, but not in code, links or headings", () => {
    const body = [
      "See #12 and (#13), not issue#14 or https://x.org/a#15.",
      "# Heading",
      "Use `#16` here, and o/r#17.",
      "```",
      "#18 in a fence",
      "```",
      "#19 after it.\r\nWindows line.",
    ].join("\n");
    expect(bodyMarkdown(body, "github.com", "fzn0x/nether")).toBe(
      [
        "See [#12](https://github.com/fzn0x/nether/issues/12) and ([#13](https://github.com/fzn0x/nether/issues/13)), not issue#14 or https://x.org/a#15.",
        "# Heading",
        "Use `#16` here, and [o/r#17](https://github.com/o/r/issues/17).",
        "```",
        "#18 in a fence",
        "```",
        "[#19](https://github.com/fzn0x/nether/issues/19) after it.",
        "Windows line.",
      ].join("\n"),
    );
  });

  it("keeps the newest blocks' answers alone", async () => {
    const answers = Array.from({ length: keptBlocks + 3 }, () => () => ok([issue]));
    const { reach, kept } = fakeReach([github], answers);
    for (let at = 0; at < keptBlocks + 3; at++) {
      await blockOutput(reach, `repo: o/r${String(at)}`, "en");
    }
    const blocks = readKeptBlocks(kept.get("blocks"));
    expect(blocks.size).toBe(keptBlocks);
    expect([...blocks.keys()].at(-1)).toBe(`g1 repo: o/r${String(keptBlocks + 2)}`);
    expect(readKeptBlocks("odd").size).toBe(0);
  });
});

describe("what the plugin shows", () => {
  it("makes a card in plain fields, a line for a note, and escapes what GitHub writes", () => {
    const item = readItem({ ...issue, title: "Crash <script>alert(1)</script> *now*" });
    if (item === undefined) throw new Error("No item.");
    expect(cardOf(item, "en")).toEqual({
      title: "#1347 Crash <script>alert(1)</script> *now*",
      site: "octocat/Hello-World",
      state: "open",
      facts: [
        { name: "Author", value: "octocat" },
        { name: "Labels", value: "bug" },
        { name: "Assignees", value: "octocat, hubot" },
        { name: "Changed", value: "Apr 22, 2011" },
      ],
      actions: [{ id: "copy", name: "Copy into the note" }],
    });
    expect(itemLine(item)).toBe(
      `- [octocat/Hello-World#1347](${issue.html_url}) Crash \\<script\\>alert(1)\\</script\\> \\*now\\* (open)`,
    );
    const html = tableHtml([item], "en", undefined);
    expect(html).toContain("Crash &lt;script&gt;alert(1)&lt;/script&gt; *now*");
    expect(html).not.toContain("<script>");
    expect(tableHtml([], "en", undefined)).toBe("<p>Nothing matches.</p>");
  });
});
