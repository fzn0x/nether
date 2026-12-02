// The GitHub plugin: a link to an issue or a pull request, alone
// on its line, previews as its number and title, its repository, its state
// and its facts, with **Copy into the note**; and a `github` code block
// shows a repository's issues and pull requests, or a search, as a table
// of links. It is one of Nether's integrations: a built-in plugin that runs
// apart, in the sandbox, written only against the public SDK, reaching
// GitHub only through the app's connections. The last answer of each block
// is kept on the device and shown, with its time, while GitHub is away.
import {
  type CodeBlockOutput,
  type Json,
  type PluginVault,
  definePlugin,
  isJsonObject,
} from "@nether/plugin-api";
import {
  type Item,
  type Reach,
  connectionFor,
  fetchItem,
  listItems,
  readBlock,
  readLink,
} from "./github.ts";
import { databaseFor } from "./rows.ts";
import { cardOf, fill, itemLine, tableHtml, words } from "./view.ts";

/** How many blocks' last answers the store keeps, the newest. */
export const keptBlocks = 20;

interface KeptBlock {
  readonly at: number;
  readonly items: readonly Item[];
}

/**
 * Imports what a block lists as a database, through the app, which shows
 * the person the rows first; read from GitHub again, bodies and all.
 */
export async function importBlock(
  reach: Reach,
  vault: Pick<PluginVault, "importDatabase">,
  source: string,
): Promise<void> {
  const ask = readBlock(source);
  if ("error" in ask) throw new Error(ask.error);
  const connection = await connectionFor(reach, ask.host);
  if (connection === undefined) {
    throw new Error(fill(words.noConnection, { host: ask.host ?? "github.com" }));
  }
  const items = await listItems(reach, connection, ask);
  await vault.importDatabase(databaseFor(ask, connection.web ?? ask.host ?? "github.com", items));
}

/** The blocks' last answers as the store keeps them, newest last; what does not read is left out. */
export function readKeptBlocks(value: Json | undefined): Map<string, KeptBlock> {
  const kept = new Map<string, KeptBlock>();
  if (value === undefined || !isJsonObject(value)) return kept;
  for (const [key, entry] of Object.entries(value)) {
    if (!isJsonObject(entry) || typeof entry.at !== "number" || !Array.isArray(entry.items)) {
      continue;
    }
    kept.set(key, {
      at: entry.at,
      items: entry.items.flatMap((each) => {
        const item = isJsonObject(each) ? readKeptItem(each) : undefined;
        return item === undefined ? [] : [item];
      }),
    });
  }
  return kept;
}

/** An item as the store keeps it, in the plugin's own fields. */
function readKeptItem(value: Readonly<Record<string, Json>>): Item | undefined {
  const { number, title, kind, state, url, repo, author, labels, assignees, updated } = value;
  if (
    typeof number !== "number" ||
    typeof title !== "string" ||
    (kind !== "issue" && kind !== "pull") ||
    (state !== "open" && state !== "closed" && state !== "merged" && state !== "draft") ||
    typeof url !== "string" ||
    typeof repo !== "string"
  ) {
    return undefined;
  }
  const strings = (list: Json | undefined) =>
    Array.isArray(list) ? list.filter((each): each is string => typeof each === "string") : [];
  return {
    number,
    title,
    kind,
    state,
    url,
    repo,
    author: typeof author === "string" ? author : "",
    labels: strings(labels),
    assignees: strings(assignees),
    updated: typeof updated === "string" ? updated : "",
  };
}

const blocksKey = "blocks";

/** Keeps a block's answer, the newest of them, at most `keptBlocks`. */
async function keepBlock(reach: Reach, key: string, block: KeptBlock): Promise<void> {
  const kept = readKeptBlocks(await reach.store.get(blocksKey));
  kept.delete(key);
  kept.set(key, block);
  const newest = [...kept].slice(-keptBlocks);
  await reach.store.set(
    blocksKey,
    Object.fromEntries(
      newest.map(([each, { at, items }]) => [
        each,
        {
          at,
          // Bodies are left out: the store keeps what a table shows.
          items: items.map((item) => ({
            number: item.number,
            title: item.title,
            kind: item.kind,
            state: item.state,
            url: item.url,
            repo: item.repo,
            author: item.author,
            labels: [...item.labels],
            assignees: [...item.assignees],
            updated: item.updated,
          })),
        },
      ]),
    ),
  );
}

/**
 * A block's table: GitHub's answer, kept, with Import as database; or,
 * when GitHub cannot be read, what was kept, with why.
 */
export async function blockOutput(
  reach: Reach,
  source: string,
  language: string,
  now: number = Date.now(),
): Promise<CodeBlockOutput & object> {
  const ask = readBlock(source);
  if ("error" in ask) return { error: ask.error };
  const connection = await connectionFor(reach, ask.host);
  if (connection === undefined) {
    return { error: fill(words.noConnection, { host: ask.host ?? "github.com" }) };
  }
  const key = `${connection.id} ${source.trim()}`;
  try {
    const items = await listItems(reach, connection, ask);
    await keepBlock(reach, key, { at: now, items });
    return {
      html: tableHtml(items, language, { at: now }),
      actions: [{ id: "import", name: words.importAction }],
    };
  } catch (error) {
    const failed = error instanceof Error ? error.message : String(error);
    const kept = readKeptBlocks(await reach.store.get(blocksKey)).get(key);
    return { html: tableHtml(kept?.items ?? [], language, { at: kept?.at ?? 0, failed }) };
  }
}

export default definePlugin({
  async activate(context) {
    const reach: Reach = context;

    /** The item a link names, read through the connection of its host; none when no connection reaches it. */
    const itemOf = async (url: string): Promise<Item | undefined> => {
      const link = readLink(url);
      if (link === undefined) return undefined;
      const connection = await connectionFor(reach, link.host);
      if (connection === undefined) return undefined;
      return fetchItem(reach, connection, link);
    };

    await context.linkPreviews.register("issues", {
      async preview(url) {
        const item = await itemOf(url);
        return item === undefined ? undefined : cardOf(item, context.language);
      },
      async act(action, url, note) {
        if (action !== "copy" || note === undefined) return;
        const item = await itemOf(url);
        if (item === undefined) return;
        const text = await context.vault.read(note.path);
        const gap = text.endsWith("\n\n") || text === "" ? "" : text.endsWith("\n") ? "\n" : "\n\n";
        await context.vault.write(note.path, `${text}${gap}${itemLine(item)}\n`);
      },
    });

    await context.codeBlocks.register(
      "github",
      (source) => blockOutput(reach, source, context.language),
      async (action, source) => {
        if (action === "import") await importBlock(reach, context.vault, source);
      },
    );
  },
});
