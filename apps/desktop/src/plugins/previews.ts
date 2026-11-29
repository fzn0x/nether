// The links plugins preview (ADR 0090): each entry a plugin's manifest
// declares, by its hosts and, for Nether's own, its connections' web hosts,
// as a GitHub Enterprise Server's. A link's card is the plain fields the
// plugin answers, read here and drawn by the app, so nothing of the
// plugin's draws in the page.
import type {
  Json,
  LinkPreviewAction,
  LinkPreviewCard,
  LinkPreviewFact,
  NoteContext,
} from "@nether/plugin-api";
import { isJsonObject, previewsHost } from "@nether/plugin-api";

/** A plugin's previews of some links. */
export interface PreviewEntry {
  /** As `github:issues`. */
  readonly id: string;
  readonly plugin: string;
  readonly hosts: readonly string[];
  /** Its connections' web hosts, when its manifest counts them. */
  readonly connectionHosts?: () => Promise<readonly string[]>;
  /** The link's card; none when the plugin has none for it. */
  readonly preview: (url: string) => Promise<LinkPreviewCard | undefined>;
  /** Does one of the card's actions, for the note the link is in. */
  readonly act: (action: string, url: string, note: NoteContext | undefined) => Promise<void>;
}

export class LinkPreviewRegistry {
  readonly #entries = new Map<string, PreviewEntry>();

  /** Adds an entry; gives what takes it away. */
  add(entry: PreviewEntry): () => void {
    this.#entries.set(entry.id, entry);
    return () => {
      if (this.#entries.get(entry.id) === entry) this.#entries.delete(entry.id);
    };
  }

  /** The entry that previews a link, if one does: an `https:` link at one of its hosts. */
  async forUrl(url: string): Promise<PreviewEntry | undefined> {
    let host: string;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") return undefined;
      host = parsed.host;
    } catch {
      return undefined;
    }
    for (const entry of this.#entries.values()) {
      if (previewsHost(entry.hosts, host)) return entry;
    }
    for (const entry of this.#entries.values()) {
      const own = (await entry.connectionHosts?.()) ?? [];
      if (own.includes(host.toLowerCase())) return entry;
    }
    return undefined;
  }
}

/** Text a card takes, cut to a length a card shows. */
function text(value: Json | undefined, most: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed === "") return undefined;
  return trimmed.length > most ? `${trimmed.slice(0, most - 1)}…` : trimmed;
}

/** A card as a plugin answered it; none when it answered none, or one that does not read. */
export function readCard(value: Json): LinkPreviewCard | undefined {
  if (!isJsonObject(value)) return undefined;
  const title = text(value.title, 300);
  if (title === undefined) return undefined;
  const description = text(value.description, 1000);
  const site = text(value.site, 200);
  const state = text(value.state, 40);
  const facts: LinkPreviewFact[] = (Array.isArray(value.facts) ? value.facts : [])
    .flatMap((fact) => {
      if (!isJsonObject(fact)) return [];
      const name = text(fact.name, 60);
      const shown = text(fact.value, 300);
      return name === undefined || shown === undefined ? [] : [{ name, value: shown }];
    })
    .slice(0, 12);
  const actions: LinkPreviewAction[] = (Array.isArray(value.actions) ? value.actions : [])
    .flatMap((action) => {
      if (!isJsonObject(action) || typeof action.id !== "string") return [];
      const name = text(action.name, 60);
      return name === undefined || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(action.id)
        ? []
        : [{ id: action.id, name }];
    })
    .slice(0, 4);
  return {
    title,
    ...(description === undefined ? {} : { description }),
    ...(site === undefined ? {} : { site }),
    ...(state === undefined ? {} : { state }),
    ...(facts.length === 0 ? {} : { facts }),
    ...(actions.length === 0 ? {} : { actions }),
  };
}
