// What the Slack plugin shows and writes (ADR 0090): a message link's
// card, in plain fields the app draws, with its author, its channel, its
// time and the start of its text; and a clip, a quote callout of the
// message or its thread that takes the link's place, with Slack's markup
// as Markdown: bold, italics, strikes, code, links, and mentions of people
// and channels by name. Its words are its own, in English for now, as the
// app's are.
import type { LinkPreviewCard } from "@nether/plugin-api";
import { type Message, slackWords } from "./slack.ts";

export const words = {
  time: "Time",
  replies: "Replies",
  clip: "Clip into the note",
  clipThread: "Clip the thread",
  open: "Open in Slack",
  someone: "Someone",
} as const;

/** The names a clip writes people and channels by, as read; an ID where none was. */
export interface Names {
  readonly people: ReadonlyMap<string, string>;
  readonly channels: ReadonlyMap<string, string>;
}

/** Slack's entities, as its text escapes `&`, `<` and `>`. */
function unescape(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** A `<...>` of Slack's markup, as Markdown: a person, a channel, a group, a date or a link. */
function token(inner: string, names: Names): string {
  const bar = inner.indexOf("|");
  const target = bar < 0 ? inner : inner.slice(0, bar);
  const label = bar < 0 ? "" : inner.slice(bar + 1);
  if (target.startsWith("@")) {
    const id = target.slice(1);
    return `@${names.people.get(id) ?? (label || id)}`;
  }
  if (target.startsWith("#")) {
    const id = target.slice(1);
    return `#${names.channels.get(id) ?? (label || id)}`;
  }
  if (target.startsWith("!")) {
    const special = target.slice(1);
    if (special === "here" || special === "channel" || special === "everyone") return `@${special}`;
    if (label !== "") return unescape(label);
    return special.startsWith("subteam^") ? "@group" : `@${special}`;
  }
  const url = unescape(target);
  if (!/^(https?|mailto):/i.test(url)) return unescape(label || target);
  return label === "" ? `<${url}>` : `[${unescape(label).replace(/[[\]]/g, "\\$&")}](${url})`;
}

/** Slack's markup outside code, as Markdown. */
function prose(text: string, names: Names): string {
  const tokens: string[] = [];
  // Its <...> first, kept apart while the marks around them change.
  const held = text.replace(/<([^<>\n]+)>/g, (_whole, inner: string) => {
    tokens.push(token(inner, names));
    return `${String(tokens.length - 1)}`;
  });
  const marked = held
    .replace(/(^|[\s(])\*([^*\n]+?)\*(?=$|[\s.,!?;:)])/gm, "$1**$2**")
    .replace(/(^|[\s(])_([^_\n]+?)_(?=$|[\s.,!?;:)])/gm, "$1*$2*")
    .replace(/(^|[\s(])~([^~\n]+?)~(?=$|[\s.,!?;:)])/gm, "$1~~$2~~");
  return unescape(marked).replace(/(\d+)/g, (_whole, at: string) => tokens[Number(at)] ?? "");
}

/** A message's text, in Slack's markup, as Markdown: code kept as it is, a block of it fenced. */
export function toMarkdown(text: string, names: Names): string {
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, at) => {
      if (at % 2 === 0) return prose(part, names);
      if (part.startsWith("```")) {
        const code = unescape(part.slice(3, -3)).replace(/^\n+|\n+$/g, "");
        return `\n\`\`\`\n${code}\n\`\`\`\n`;
      }
      return unescape(part);
    })
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A message's text as plain words, for a card: its marks left out. */
export function toPlain(text: string, names: Names): string {
  return toMarkdown(text, names)
    .replace(/```\n?|`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/\*\*|~~/g, "")
    .replace(/(^|\s)\*(?=\S)/g, "$1")
    .replace(/(\S)\*(?=$|[\s.,!?;:)])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** A message's time, as `2026-11-17 10:02` in the device's zone. */
export function timeOf(ts: string): string {
  const date = new Date(Number(ts) * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  return (
    `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())} ` +
    `${two(date.getHours())}:${two(date.getMinutes())}`
  );
}

/** Who wrote a message, by name. */
export function authorOf(message: Message, names: Names): string {
  if (message.user !== undefined) return names.people.get(message.user) ?? message.user;
  return message.bot ?? words.someone;
}

/** Where a message is, as `#launch`, or a direct message. */
export function placeOf(channel: string, names: Names): string {
  if (channel.startsWith("D")) return slackWords.directMessage;
  return `#${names.channels.get(channel) ?? channel}`;
}

/** The most of a message's text a card shows. */
export const startLength = 200;

/** A message's card, with its clips; Clip the thread where it has one. */
export function cardOf(message: Message, channel: string, names: Names): LinkPreviewCard {
  const plain = toPlain(message.text, names);
  const start =
    plain.length > startLength ? `${plain.slice(0, startLength - 1).trimEnd()}…` : plain;
  const threaded = message.replies > 0 || message.thread !== undefined;
  return {
    title: authorOf(message, names),
    ...(start === "" ? {} : { description: start }),
    site: placeOf(channel, names),
    facts: [
      { name: words.time, value: timeOf(message.ts) },
      ...(message.replies > 0 ? [{ name: words.replies, value: String(message.replies) }] : []),
    ],
    actions: [
      { id: "clip", name: words.clip },
      ...(threaded ? [{ id: "clip-thread", name: words.clipThread }] : []),
    ],
  };
}

/** Lines as a quote's. */
function quoted(lines: readonly string[]): string[] {
  return lines.map((line) => (line === "" ? ">" : `> ${line}`));
}

/**
 * A clip: a quote callout of a message, or of a thread's messages in order,
 * each reply under its author and time, and the link to open it in Slack.
 */
export function calloutOf(
  messages: readonly Message[],
  channel: string,
  names: Names,
  url: string,
): string {
  const [first, ...rest] = messages;
  if (first === undefined) return "";
  const day = timeOf(first.ts).slice(0, 10);
  const lines = [
    `> [!quote] ${authorOf(first, names)} in ${placeOf(channel, names)}, ${timeOf(first.ts)}`,
    ...quoted(toMarkdown(first.text, names).split("\n")),
  ];
  for (const reply of rest) {
    const time = timeOf(reply.ts);
    lines.push(
      ">",
      `> **${authorOf(reply, names)}**, ${time.startsWith(day) ? time.slice(11) : time}`,
      ...quoted(toMarkdown(reply.text, names).split("\n")),
    );
  }
  lines.push(`> [${words.open}](${url})`);
  return lines.join("\n");
}

/**
 * A note's text with a clip in the link's place: the line that holds the
 * link alone is replaced; a link amid other text stays, the clip under its
 * line; and a link not found has the clip at the end.
 */
export function replaceLink(note: string, url: string, clip: string): string {
  const lines = note.split("\n");
  const at = lines.findIndex((line) => line.includes(url));
  if (at < 0) {
    const gap = note === "" || note.endsWith("\n\n") ? "" : note.endsWith("\n") ? "\n" : "\n\n";
    return `${note}${gap}${clip}\n`;
  }
  const line = (lines[at] ?? "").trim();
  const alone =
    line === url || line === `<${url}>` || /^\[[^\]]*\]\(([^)]*)\)$/.exec(line)?.[1] === url;
  const before = lines.slice(0, at);
  const after = lines.slice(at + 1);
  const next = after[0] === undefined || after[0] === "" ? after : ["", ...after];
  return alone
    ? [...before, ...clip.split("\n"), ...next].join("\n")
    : [...before, lines[at] ?? "", "", ...clip.split("\n"), ...next].join("\n");
}
