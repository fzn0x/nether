// The Slack plugin (ADR 0090) on answers shaped as Slack's Web API
// reference shows them: `conversations.replies` of a thread, in pages,
// `users.info` and `conversations.info`, and errors as `ok: false`; links
// to a message and to a reply; Slack's markup turned into Markdown; and a
// clip taking the link's place in its note.
import type {
  Connection,
  HttpRequest,
  HttpResponse,
  LinkPreviewHandler,
  PluginContext,
} from "@nether/plugin-api";
import { slackConnection } from "@nether/integrations";
import { describe, expect, it } from "vitest";
import { checkText, connectionLine, deviceOnly, hasForm } from "../src/ConnectionsSettings.tsx";
import plugin from "../src/plugins/slack/main.ts";
import {
  type Reach,
  channelsOf,
  connectionFor,
  fetchMessage,
  fetchThread,
  namesOf,
  readLink,
  readMessage,
} from "../src/plugins/slack/slack.ts";
import {
  type Names,
  calloutOf,
  cardOf,
  replaceLink,
  timeOf,
  toMarkdown,
  toPlain,
} from "../src/plugins/slack/view.ts";

const slack: Connection = {
  id: "s1",
  service: "slack",
  name: "Slack (acme)",
  account: "ada",
  address: "https://slack.com/api/",
  web: "acme.slack.com",
  where: "device",
};

/** A message's timestamp for a time on the device's clock, as Slack writes one. */
function stamp(hour: number, minute: number, day = 17): string {
  return `${String(new Date(2026, 10, day, hour, minute).getTime() / 1000)}.000100`;
}

const first = stamp(10, 2);
const reply = stamp(10, 5);
const link = `https://acme.slack.com/archives/C0123/p${first.replace(".", "")}`;

const ok = (body: Record<string, unknown>): HttpResponse => ({
  status: 200,
  headers: { "content-type": "application/json; charset=utf-8" },
  text: JSON.stringify({ ok: true, ...body }),
});

const people: Readonly<Record<string, string>> = { U1: "Ada Lovelace", U2: "Grace Hopper" };

/** Slack, answering each method by its arguments. */
function fakeReach(connections: Connection[], replies: (request: URLSearchParams) => HttpResponse) {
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
        const [method = "", query = ""] = (request.url ?? "").split("?");
        const args = new URLSearchParams(query);
        if (method === "conversations.replies") return Promise.resolve(replies(args));
        if (method === "users.info") {
          const name = people[args.get("user") ?? ""];
          return Promise.resolve(
            name === undefined
              ? ok({ ok: false, error: "user_not_found" })
              : ok({ user: { name: "x", profile: { display_name: "", real_name: name } } }),
          );
        }
        if (method === "conversations.info") {
          return Promise.resolve(
            args.get("channel") === "C0123"
              ? ok({ channel: { id: "C0123", name: "launch" } })
              : ok({ ok: false, error: "missing_scope" }),
          );
        }
        return Promise.resolve(ok({ ok: false, error: "unknown_method" }));
      },
    },
  };
  return { reach, sent };
}

/** A thread of a message and its reply, as `conversations.replies` gives it. */
const thread = () =>
  ok({
    messages: [
      {
        type: "message",
        user: "U1",
        text: "We ship on *Friday*. See <https://example.org/plan|the plan> &amp; ask <@U2>.",
        ts: first,
        thread_ts: first,
        reply_count: 1,
      },
      { type: "message", user: "U2", text: "Agreed.", ts: reply, thread_ts: first },
    ],
    has_more: false,
  });

const names: Names = {
  people: new Map(Object.entries(people)),
  channels: new Map([["C0123", "launch"]]),
};

describe("links", () => {
  it("name a message by its channel and timestamp, a reply with its thread", () => {
    expect(readLink(link)).toEqual({ host: "acme.slack.com", channel: "C0123", ts: first });
    expect(
      readLink(
        `https://Acme.slack.com/archives/C0123/p${reply.replace(".", "")}?thread_ts=${first}&cid=C0123`,
      ),
    ).toEqual({ host: "acme.slack.com", channel: "C0123", ts: reply, thread: first });
    expect(readLink("https://acme.slack.com/archives/C0123")).toBeUndefined();
    expect(readLink("https://acme.slack.com/archives/C0123/p123")).toBeUndefined();
    expect(
      readLink(`https://example.org/archives/C0123/p${first.replace(".", "")}`),
    ).toBeUndefined();
    expect(
      readLink(`http://acme.slack.com/archives/C0123/p${first.replace(".", "")}`),
    ).toBeUndefined();
    expect(readLink("no link")).toBeUndefined();
  });

  it("are read through the connection of their workspace", async () => {
    const other = { ...slack, id: "s2", web: "other.slack.com" };
    const { reach } = fakeReach([other, slack], thread);
    expect((await connectionFor(reach, "acme.slack.com"))?.id).toBe("s1");
    expect(await connectionFor(reach, "nowhere.slack.com")).toBeUndefined();
  });
});

describe("Slack's markup", () => {
  it("becomes Markdown: marks, links, people, channels and code", () => {
    expect(
      toMarkdown(
        "*bold* _italic_ ~gone~ `*code*` <https://x.org|a [b]> <https://y.org> <mailto:a@b.c|mail> " +
          "<@U2> <@U9|someone> <#C0123> <#C9|other> <!here> <!subteam^S1|@devs> " +
          "<!date^1392734382^{date}|Feb 18> 3 &lt; 4 &amp;&amp; 5 &gt; 2",
        names,
      ),
    ).toBe(
      "**bold** *italic* ~~gone~~ `*code*` [a \\[b\\]](https://x.org) <https://y.org> [mail](mailto:a@b.c) " +
        "@Grace Hopper @someone #launch #other @here @devs Feb 18 3 < 4 && 5 > 2",
    );
    expect(toMarkdown("Run:\n```npm test\n&lt;ok&gt;```\ndone", names)).toBe(
      "Run:\n\n```\nnpm test\n<ok>\n```\n\ndone",
    );
    expect(toPlain("We ship on *Friday*, see <https://x.org|the plan>.", names)).toBe(
      "We ship on Friday, see the plan.",
    );
  });
});

describe("messages and threads", () => {
  it("read as Slack gives them, a bot's by its name", () => {
    expect(
      readMessage({ ts: first, user: "U1", text: "Hi", reply_count: 2, thread_ts: first }),
    ).toEqual({
      ts: first,
      user: "U1",
      text: "Hi",
      replies: 2,
      thread: first,
    });
    expect(readMessage({ ts: first, bot_profile: { name: "Deploys" }, text: "Done" })).toEqual({
      ts: first,
      bot: "Deploys",
      text: "Done",
      replies: 0,
    });
    expect(readMessage({ ts: "soon" })).toBeUndefined();
  });

  it("are read a page at a time, and a message found in its thread", async () => {
    let page = 0;
    const { reach, sent } = fakeReach([slack], (args) => {
      page++;
      return page === 1
        ? ok({
            messages: [{ user: "U1", text: "One", ts: first, reply_count: 1 }],
            response_metadata: { next_cursor: "next" },
          })
        : args.get("cursor") === "next"
          ? ok({ messages: [{ user: "U2", text: "Two", ts: reply, thread_ts: first }] })
          : ok({ ok: false, error: "invalid_cursor" });
    });
    const target = readLink(link);
    if (target === undefined) throw new Error("No link.");
    const read = await fetchThread(reach, slack, target);
    expect(read.map((each) => each.text)).toEqual(["One", "Two"]);
    expect(sent[0]?.url).toBe(`conversations.replies?channel=C0123&ts=${first}&limit=200`);
    expect(sent[1]?.url).toContain("cursor=next");
    page = 0;
    const found = await fetchMessage(reach, slack, { ...target, ts: reply, thread: first });
    expect(found.message.text).toBe("Two");
  });

  it("say why they cannot be read, in the plugin's words", async () => {
    const target = readLink(link);
    if (target === undefined) throw new Error("No link.");
    const failing = (body: HttpResponse) => fakeReach([slack], () => body).reach;
    await expect(
      fetchMessage(failing(ok({ ok: false, error: "token_revoked" })), slack, target),
    ).rejects.toThrow("Slack refused the connection's token.");
    await expect(
      fetchMessage(failing(ok({ ok: false, error: "thread_not_found" })), slack, target),
    ).rejects.toThrow("Slack has no such message");
    await expect(
      fetchMessage(failing({ status: 429, headers: {}, text: "" }), slack, target),
    ).rejects.toThrow("Slack's limit of requests is spent");
    await expect(
      fetchMessage(failing(ok({ ok: false, error: "fatal_error" })), slack, target),
    ).rejects.toThrow("Slack said fatal_error.");
    await expect(fetchMessage(failing(ok({ messages: [] })), slack, target)).rejects.toThrow(
      "Slack has no such message",
    );
  });

  it("name their people and channels, an ID where one cannot be read", async () => {
    const { reach } = fakeReach([slack], thread);
    const messages = [
      { ts: first, user: "U1", text: "Ask <@U2> and <@U7> in <#C9>.", replies: 0 },
    ] as const;
    expect([...(await namesOf(reach, slack, messages))]).toEqual([
      ["U1", "Ada Lovelace"],
      ["U2", "Grace Hopper"],
    ]);
    expect([...(await channelsOf(reach, slack, "C0123", messages))]).toEqual([["C0123", "launch"]]);
    expect([...(await channelsOf(reach, slack, "D0123", []))]).toEqual([]);
  });
});

describe("what the plugin shows and clips", () => {
  const message = {
    ts: first,
    user: "U1",
    text: "We ship on *Friday*.",
    replies: 1,
    thread: first,
  };

  it("shows a card of the author, the channel, the time and the start of the text", () => {
    expect(cardOf(message, "C0123", names)).toEqual({
      title: "Ada Lovelace",
      description: "We ship on Friday.",
      site: "#launch",
      facts: [
        { name: "Time", value: "2026-11-17 10:02" },
        { name: "Replies", value: "1" },
      ],
      actions: [
        { id: "clip", name: "Clip into the note" },
        { id: "clip-thread", name: "Clip the thread" },
      ],
    });
    const alone = cardOf(
      { ...message, replies: 0, thread: undefined, text: "x".repeat(300) },
      "D1",
      names,
    );
    expect(alone.site).toBe("a direct message");
    expect(alone.description).toHaveLength(200);
    expect(alone.actions).toEqual([{ id: "clip", name: "Clip into the note" }]);
    expect(timeOf(stamp(9, 5))).toBe("2026-11-17 09:05");
  });

  it("clips a message, or its thread, as a quote callout with the link", () => {
    expect(calloutOf([message], "C0123", names, link)).toBe(
      [
        "> [!quote] Ada Lovelace in #launch, 2026-11-17 10:02",
        "> We ship on **Friday**.",
        `> [Open in Slack](${link})`,
      ].join("\n"),
    );
    const replies = [
      message,
      { ts: reply, user: "U2", text: "Agreed.\n\nOn it.", replies: 0, thread: first },
      { ts: stamp(9, 0, 18), bot: "Deploys", text: "Shipped.", replies: 0, thread: first },
    ];
    expect(calloutOf(replies, "C0123", names, link)).toBe(
      [
        "> [!quote] Ada Lovelace in #launch, 2026-11-17 10:02",
        "> We ship on **Friday**.",
        ">",
        "> **Grace Hopper**, 10:05",
        "> Agreed.",
        ">",
        "> On it.",
        ">",
        "> **Deploys**, 2026-11-18 09:00",
        "> Shipped.",
        `> [Open in Slack](${link})`,
      ].join("\n"),
    );
    expect(calloutOf([], "C0123", names, link)).toBe("");
  });

  it("puts a clip in the link's place, or under a line the link shares", () => {
    expect(replaceLink(`# Launch\n\n<${link}>\n\nLater.\n`, link, "> clip")).toBe(
      "# Launch\n\n> clip\n\nLater.\n",
    );
    expect(replaceLink(`[the message](${link})\nNext.`, link, "> clip")).toBe("> clip\n\nNext.");
    expect(replaceLink(`See ${link} here.\n`, link, "> clip")).toBe(
      `See ${link} here.\n\n> clip\n`,
    );
    expect(replaceLink("# Launch\n", link, "> clip")).toBe("# Launch\n\n> clip\n");
  });
});

describe("Clip into the note", () => {
  async function started(note: string) {
    const { reach, sent } = fakeReach([slack], thread);
    let text = note;
    let handler: LinkPreviewHandler | undefined;
    const context = {
      ...reach,
      language: "en",
      linkPreviews: {
        register(id: string, given: LinkPreviewHandler) {
          expect(id).toBe("messages");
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
      },
    } as unknown as PluginContext;
    await plugin.activate(context);
    if (handler === undefined) throw new Error("No handler.");
    return { handler, text: () => text, sent };
  }

  const note = { id: "n1", title: "Launch", path: "Launch.md" };

  it("previews a message, and clips it, then its thread, in the link's place", async () => {
    const run = await started(`# Launch\n\n<${link}>\n`);
    const card = await run.handler.preview(link);
    expect(card?.title).toBe("Ada Lovelace");
    expect(card?.description).toBe("We ship on Friday. See the plan & ask @Grace Hopper.");
    expect(
      await run.handler.preview("https://nowhere.slack.com/archives/C1/p1763373720000100"),
    ).toBeUndefined();
    await run.handler.act?.("clip", link, note);
    expect(run.text()).toBe(
      [
        "# Launch",
        "",
        "> [!quote] Ada Lovelace in #launch, 2026-11-17 10:02",
        "> We ship on **Friday**. See [the plan](https://example.org/plan) & ask @Grace Hopper.",
        `> [Open in Slack](${link})`,
        "",
      ].join("\n"),
    );
    const threaded = await started(`<${link}>`);
    await threaded.handler.act?.("clip-thread", link, note);
    expect(threaded.text()).toContain("> **Grace Hopper**, 10:05\n> Agreed.\n");
    // Each request went through the app, with no token of the plugin's own.
    expect(threaded.sent.every((each) => each.connection === "s1")).toBe(true);
  });
});

describe("the Connections tab's words for Slack", () => {
  it("say where a connection is, and why Slack refused one", () => {
    expect(
      connectionLine(
        slackConnection({ id: "s1", name: "", account: "ada", web: "acme.slack.com" }),
      ),
    ).toBe("Slack at acme.slack.com. As ada.");
    expect(checkText({ problem: "unauthorized" }, "slack")).toBe("Slack refused the token.");
    expect(checkText({ problem: "unreachable", message: "Slack said ratelimited." }, "slack")).toBe(
      "Slack could not be read: Slack said ratelimited.",
    );
    expect(checkText({ problem: "status", status: 503 }, "slack")).toBe("Slack answered 503.");
    expect([hasForm("slack"), deviceOnly("slack")]).toEqual([true, true]);
  });
});
