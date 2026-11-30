// What the Slack plugin reads of Slack (ADR 0090): the message a link
// names, and its thread, by `conversations.replies`; the people who wrote
// them and whom they mention, by `users.info`; and the channel they are
// in, by `conversations.info`. Each through the app, with the Slack
// connection whose workspace is the link's. Nether only reads.
import type { Connection, HttpResponse, PluginContext } from "@nether/plugin-api";

/** What the plugin reaches: its connections and requests through the app. */
export type Reach = Pick<PluginContext, "connections" | "http">;

export const slackWords = {
  notFound: "Slack has no such message, or the connection may not read it.",
  refused: "Slack refused the connection's token.",
  limited: "Slack's limit of requests is spent; try again in a minute.",
  said: "Slack said {error}.",
  answered: "Slack answered {status}.",
  notJson: "Slack's answer does not read.",
  directMessage: "a direct message",
} as const;

export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** A message a link names. */
export interface MessageLink {
  /** Its workspace's host, as `acme.slack.com`. */
  readonly host: string;
  readonly channel: string;
  /** Its timestamp, Slack's ID of a message, as `1763373720.000100`. */
  readonly ts: string;
  /** Its thread's, for a reply. */
  readonly thread?: string;
}

const channelPattern = /^[CDG][A-Z0-9]{2,}$/;
const tsPattern = /^\d{10}\.\d{6}$/;

/** The message a link is to: `https://<workspace>.slack.com/archives/<channel>/p<ts>`, a reply's with its `thread_ts`. */
export function readLink(url: string): MessageLink | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const host = parsed.host.toLowerCase();
  if (parsed.protocol !== "https:" || !host.endsWith(".slack.com")) return undefined;
  const [archives = "", channel = "", stamp = "", ...rest] = parsed.pathname
    .split("/")
    .filter((part) => part !== "");
  const digits = /^p(\d{16})$/.exec(stamp)?.[1];
  if (archives !== "archives" || !channelPattern.test(channel) || digits === undefined) {
    return undefined;
  }
  if (rest.length > 0) return undefined;
  const thread = parsed.searchParams.get("thread_ts") ?? "";
  return {
    host,
    channel,
    ts: `${digits.slice(0, 10)}.${digits.slice(10)}`,
    ...(tsPattern.test(thread) ? { thread } : {}),
  };
}

/** The Slack connection whose workspace is at a host. */
export async function connectionFor(reach: Reach, host: string): Promise<Connection | undefined> {
  return (await reach.connections.list()).find(
    (each) => each.service === "slack" && each.web?.toLowerCase() === host,
  );
}

/** A message as the plugin shows it. */
export interface Message {
  readonly ts: string;
  /** Who wrote it: a person's ID, or none for a bot's. */
  readonly user?: string;
  /** A bot's or an app's name, where no person wrote it. */
  readonly bot?: string;
  /** Its text, in Slack's markup. */
  readonly text: string;
  /** How many replies it has, as a thread's first. */
  readonly replies: number;
  /** Its thread, when it starts one or is in one. */
  readonly thread?: string;
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A message as `conversations.replies` gives it; none when it does not read. */
export function readMessage(value: unknown): Message | undefined {
  const message = record(value);
  const ts = text(message.ts);
  if (!tsPattern.test(ts)) return undefined;
  const user = text(message.user);
  const bot = text(record(message.bot_profile).name) || text(message.username);
  const replies = message.reply_count;
  const thread = text(message.thread_ts);
  return {
    ts,
    ...(user === "" ? {} : { user }),
    ...(bot === "" ? {} : { bot }),
    text: text(message.text),
    replies: typeof replies === "number" ? replies : 0,
    ...(thread === "" ? {} : { thread }),
  };
}

/** Why an answer is no success, in the plugin's words; none for Slack's `ok`. */
function problemOf(
  answer: HttpResponse,
  body: Readonly<Record<string, unknown>>,
): Error | undefined {
  if (answer.status === 429) return new Error(slackWords.limited);
  if (answer.status !== 200) {
    return new Error(fill(slackWords.answered, { status: String(answer.status) }));
  }
  if (body.ok === true) return undefined;
  const error = text(body.error);
  if (
    ["invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive"].includes(
      error,
    )
  ) {
    return new Error(slackWords.refused);
  }
  if (
    ["channel_not_found", "thread_not_found", "message_not_found", "not_in_channel"].includes(error)
  ) {
    return new Error(slackWords.notFound);
  }
  if (error === "ratelimited") return new Error(slackWords.limited);
  return new Error(fill(slackWords.said, { error: error === "" ? "nothing" : error }));
}

/** Calls a method of Slack's Web API with its arguments, through the app. */
export async function call(
  reach: Reach,
  connection: Connection,
  method: string,
  args: Readonly<Record<string, string>>,
): Promise<Readonly<Record<string, unknown>>> {
  const answer = await reach.http.fetch({
    connection: connection.id,
    url: `${method}?${new URLSearchParams(args).toString()}`,
    headers: { accept: "application/json" },
  });
  let body: Readonly<Record<string, unknown>> = {};
  try {
    body = record(JSON.parse(answer.text ?? ""));
  } catch {
    if (answer.status === 200) throw new Error(slackWords.notJson);
  }
  const problem = problemOf(answer, body);
  if (problem !== undefined) throw problem;
  return body;
}

/** The most of a thread the plugin reads. */
export const threadLimit = 1000;

/** A thread's messages, its first and its replies, in order, up to 1,000; or a message alone. */
export async function fetchThread(
  reach: Reach,
  connection: Connection,
  link: MessageLink,
): Promise<Message[]> {
  const messages: Message[] = [];
  let cursor = "";
  do {
    const body = await call(reach, connection, "conversations.replies", {
      channel: link.channel,
      ts: link.thread ?? link.ts,
      limit: "200",
      ...(cursor === "" ? {} : { cursor }),
    });
    const listed = Array.isArray(body.messages) ? body.messages : [];
    for (const each of listed) {
      const message = readMessage(each);
      if (message !== undefined) messages.push(message);
    }
    cursor = text(record(body.response_metadata).next_cursor);
  } while (cursor !== "" && messages.length < threadLimit);
  return messages.slice(0, threadLimit);
}

/** The message a link names, with its thread as read. */
export async function fetchMessage(
  reach: Reach,
  connection: Connection,
  link: MessageLink,
): Promise<{ readonly message: Message; readonly thread: readonly Message[] }> {
  const thread = await fetchThread(reach, connection, link);
  const message = thread.find((each) => each.ts === link.ts);
  if (message === undefined) throw new Error(slackWords.notFound);
  return { message, thread };
}

/** The most people the plugin names in a clip. */
export const namesLimit = 50;

/** The people of messages, the writers and whom they mention, by their names there; an ID stays where one cannot be read. */
export async function namesOf(
  reach: Reach,
  connection: Connection,
  messages: readonly Message[],
): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const message of messages) {
    if (message.user !== undefined) ids.add(message.user);
    for (const [, id = ""] of message.text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)) ids.add(id);
  }
  const names = new Map<string, string>();
  for (const id of [...ids].slice(0, namesLimit)) {
    try {
      const user = record((await call(reach, connection, "users.info", { user: id })).user);
      const profile = record(user.profile);
      const name =
        text(profile.display_name) ||
        text(profile.real_name) ||
        text(user.real_name) ||
        text(user.name);
      if (name !== "") names.set(id, name);
    } catch {
      // A person who cannot be read is named by their ID.
    }
  }
  return names;
}

/** The channels messages are in and mention, by their names; a direct message as such, and an ID where none can be read. */
export async function channelsOf(
  reach: Reach,
  connection: Connection,
  channel: string,
  messages: readonly Message[],
): Promise<Map<string, string>> {
  const ids = new Set<string>([channel]);
  for (const message of messages) {
    for (const [, id = ""] of message.text.matchAll(/<#([CG][A-Z0-9]+)>/g)) ids.add(id);
  }
  const names = new Map<string, string>();
  for (const id of [...ids].slice(0, namesLimit)) {
    if (id.startsWith("D")) continue;
    try {
      const name = text(
        record((await call(reach, connection, "conversations.info", { channel: id })).channel).name,
      );
      if (name !== "") names.set(id, name);
    } catch {
      // A channel that cannot be read is named by its ID.
    }
  }
  return names;
}
