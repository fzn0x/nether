// The previews of a vault's web links, kept in the vault's
// `.nether/previews.json`, so a note shows them again without reaching the
// page's server. A page's preview is fetched by the app when the user asks.
// A link a plugin previews, as a GitHub issue's (ADR 0090), is asked of its
// plugin as its note shows it, when what was kept of it is older than an
// hour, and its card's actions are the plugin's, done for the note.
import type { LinkPreview, LinkPreviews } from "@nether/editor";
import type { NoteContext } from "@nether/plugin-api";
import type { Vault } from "@nether/storage";
import { backend } from "./backend.ts";
import { t } from "./messages.ts";
import type { LinkPreviewRegistry } from "./plugins/previews.ts";

const previewsName = "previews";

/** How long a plugin's preview is kept before its note asks it again. */
export const pluginPreviewAge = 3_600_000;

/** A preview as the vault keeps it: a plugin's says which, and when it answered. */
export interface KeptPreview extends LinkPreview {
  readonly plugin?: string;
  readonly read?: number;
}

function texts(value: unknown, keys: readonly string[]): Record<string, string>[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const entry = item as Record<string, unknown>;
    return keys.every((key) => typeof entry[key] === "string")
      ? [Object.fromEntries(keys.map((key) => [key, entry[key] as string]))]
      : [];
  });
}

/** Previews as the vault's file keeps them; what does not read is left out. */
export function readPreviews(value: unknown): Map<string, KeptPreview> {
  const previews = new Map<string, KeptPreview>();
  if (typeof value !== "object" || value === null || Array.isArray(value)) return previews;
  for (const [url, entry] of Object.entries(value)) {
    if (typeof entry !== "object" || entry === null) continue;
    const { title, description, site, state, facts, actions, plugin, read } = entry as Record<
      string,
      unknown
    >;
    const keptFacts = texts(facts, ["name", "value"]) as { name: string; value: string }[];
    const keptActions = texts(actions, ["id", "name"]) as { id: string; name: string }[];
    previews.set(url, {
      ...(typeof title === "string" ? { title } : {}),
      ...(typeof description === "string" ? { description } : {}),
      ...(typeof site === "string" ? { site } : {}),
      ...(typeof state === "string" ? { state } : {}),
      ...(keptFacts.length === 0 ? {} : { facts: keptFacts }),
      ...(keptActions.length === 0 ? {} : { actions: keptActions }),
      ...(typeof plugin === "string" ? { plugin } : {}),
      ...(typeof read === "number" ? { read } : {}),
    });
  }
  return previews;
}

/** A vault's kept previews, one set however many notes show them. */
interface KeptPreviews {
  get(url: string): KeptPreview | undefined;
  keep(url: string, preview: KeptPreview): Promise<KeptPreview>;
  subscribe(listener: () => void): () => void;
}

const byVault = new WeakMap<Vault, KeptPreviews>();

function keptPreviews(vault: Vault): KeptPreviews {
  let previews = byVault.get(vault);
  if (previews !== undefined) return previews;
  let kept = new Map<string, KeptPreview>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  void vault.readData(previewsName).then((data) => {
    kept = new Map([...readPreviews(data), ...kept]);
    changed();
  });
  previews = {
    get: (url) => kept.get(url),
    async keep(url, preview) {
      kept.set(url, preview);
      changed();
      await vault.writeData(previewsName, Object.fromEntries(kept));
      return preview;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  byVault.set(vault, previews);
  return previews;
}

/**
 * The previews a note's links show: a page's, fetched by the app when the
 * user asks; a plugin's, asked of the plugin that previews the link, for
 * the note it is in.
 */
export function linkPreviews(
  vault: Vault,
  plugins?: LinkPreviewRegistry,
  note?: NoteContext,
  now: () => number = Date.now,
): LinkPreviews {
  const kept = keptPreviews(vault);
  const asking = new Set<string>();
  /** A plugin's card for a link, kept; none when no plugin previews it. */
  const fromPlugin = async (url: string): Promise<KeptPreview | undefined> => {
    const entry = await plugins?.forUrl(url);
    if (entry === undefined) return undefined;
    const card = await entry.preview(url);
    if (card === undefined) return undefined;
    return kept.keep(url, { ...card, plugin: entry.id, read: now() });
  };
  return {
    get: (url) => kept.get(url),
    async fetch(url) {
      return (await fromPlugin(url)) ?? kept.keep(url, await backend.fetchPreview(url));
    },
    open(url) {
      void backend.openUrl(url);
    },
    subscribe: (listener) => kept.subscribe(listener),
    refresh(url) {
      if (plugins === undefined || asking.has(url)) return;
      const read = kept.get(url)?.read;
      if (read !== undefined && now() - read < pluginPreviewAge) return;
      asking.add(url);
      // What it kept stays when the service cannot be reached, as offline.
      fromPlugin(url)
        .catch(() => undefined)
        .finally(() => {
          asking.delete(url);
        });
    },
    async act(url, action) {
      const entry = await plugins?.forUrl(url);
      if (entry === undefined) throw new Error(t("previewNoPlugin"));
      await entry.act(action, url, note);
    },
  };
}
