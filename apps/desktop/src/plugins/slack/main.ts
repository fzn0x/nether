// The Slack plugin (ADR 0090): a link to a Slack message, alone on its
// line, previews as its author, its channel, its time and the start of its
// text; and **Clip into the note** and **Clip the thread** put the message,
// or its thread, in the link's place as a quote callout, Slack's markup as
// Markdown. It is one of Nether's integrations: a built-in plugin that
// runs apart, in the sandbox, written only against the public SDK,
// reaching Slack only through the app's connections, each the person's in
// one workspace.
import { definePlugin } from "@nether/plugin-api";
import {
  type Message,
  type Reach,
  channelsOf,
  connectionFor,
  fetchMessage,
  namesOf,
  readLink,
} from "./slack.ts";
import { type Names, calloutOf, cardOf, replaceLink } from "./view.ts";

export default definePlugin({
  async activate(context) {
    const reach: Reach = context;

    /** The message a link names, its thread, and the names of its people and channels; none when no connection reaches it. */
    const read = async (url: string, all: boolean) => {
      const link = readLink(url);
      if (link === undefined) return undefined;
      const connection = await connectionFor(reach, link.host);
      if (connection === undefined) return undefined;
      const { message, thread } = await fetchMessage(reach, connection, link);
      const shown: readonly Message[] = all ? thread : [message];
      const names: Names = {
        people: await namesOf(reach, connection, shown),
        channels: await channelsOf(reach, connection, link.channel, shown),
      };
      return { link, message, thread: shown, names };
    };

    await context.linkPreviews.register("messages", {
      async preview(url) {
        const found = await read(url, false);
        return found === undefined
          ? undefined
          : cardOf(found.message, found.link.channel, found.names);
      },
      async act(action, url, note) {
        if ((action !== "clip" && action !== "clip-thread") || note === undefined) return;
        const found = await read(url, action === "clip-thread");
        if (found === undefined) return;
        const clip = calloutOf(found.thread, found.link.channel, found.names, url);
        const text = await context.vault.read(note.path);
        await context.vault.write(note.path, replaceLink(text, url, clip));
      },
    });
  },
});
