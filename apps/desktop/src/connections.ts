// The person's connections in this app (ADR 0090), which every vault's
// plugins share: kept by the backend, on this device for now, listed for
// the Connections tab and for Nether's own plugins, and used to send their
// requests, the secret read from the keychain as each is sent and never
// handed to a plugin.
import {
  type Answer,
  type CheckProblem,
  type ConnectionSecret,
  type KeptConnection,
  type PluginRequest,
  checkConnection,
  isOrigin,
  readSecret,
  sendRequest,
  shownConnection,
  writeSecret,
} from "@nether/integrations";
import type { Connection, Service } from "@nether/plugin-api";
import type { ConnectionStore } from "./backend.ts";
import type { HostConnections } from "./plugins/connections.ts";

/** The most origins a connection reaches, as the desktop's Go service keeps them. */
export const originLimit = 20;

/** Asks the person whether a connection may reach another origin; true when they allow it. */
export type AskToAllow = (connection: KeptConnection, origin: string) => Promise<boolean>;

export class ConnectionsHub {
  readonly #store: ConnectionStore;
  readonly #listeners = new Set<() => void>();
  /** The questions being asked, by connection and origin, so a plugin asking twice asks once. */
  readonly #asking = new Map<string, Promise<boolean>>();

  constructor(store: ConnectionStore) {
    this.#store = store;
  }

  /** Whether `http:` addresses may be typed, as on the desktop. */
  get http(): boolean {
    return this.#store.http;
  }

  list(): Promise<readonly KeptConnection[]> {
    return this.#store.list();
  }

  /** Calls `listener` when a connection is added, changed or removed; gives the way to stop. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }

  /** Checks a connection before it is kept; undefined when it works. */
  check(connection: KeptConnection, secret: ConnectionSecret): Promise<CheckProblem | undefined> {
    return checkConnection(connection, secret, this.#store.fetch, this.#store.http);
  }

  /** Keeps a connection with its secret, a new one when its ID is empty; gives it as kept. */
  async add(connection: KeptConnection, secret: ConnectionSecret): Promise<KeptConnection> {
    const kept = await this.#store.save(connection);
    try {
      await this.#store.setSecret(kept.id, writeSecret(secret));
    } catch (error) {
      // A connection without its secret would reach nothing.
      await this.#store.remove(kept.id);
      throw error;
    }
    this.#changed();
    return kept;
  }

  /** Renames a connection. */
  async rename(connection: KeptConnection, name: string): Promise<void> {
    await this.#store.save({ ...connection, name });
    this.#changed();
  }

  /** Forgets a connection, and its secret leaves the keychain. */
  async remove(id: string): Promise<void> {
    await this.#store.remove(id);
    this.#changed();
  }

  /**
   * Lets a CalDAV connection reach another origin its server named, as
   * iCloud's calendars are at another host than its address (ADR 0090),
   * once the person allows it: its credential goes there too. True at once
   * when it already may; false when the person says no.
   */
  async allow(id: string, origin: string, ask: AskToAllow): Promise<boolean> {
    const connection = await this.#find(id);
    if (connection.service !== "caldav") {
      throw new Error("Only a CalDAV connection may reach another origin.");
    }
    if (!isOrigin(origin) || !(origin.startsWith("https:") || this.#store.http)) {
      throw new Error(`${JSON.stringify(origin)} is not an origin the app reaches.`);
    }
    if (connection.origins.includes(origin)) return true;
    if (connection.origins.length >= originLimit) {
      throw new Error(`A connection reaches ${String(originLimit)} origins at most.`);
    }
    const key = `${id} ${origin}`;
    const asking = this.#asking.get(key);
    if (asking !== undefined) return asking;
    const answer = (async () => {
      try {
        if (!(await ask(connection, origin))) return false;
        // As it is now, which may have changed while the person was asked.
        const now = await this.#find(id);
        if (!now.origins.includes(origin)) {
          await this.#store.save({ ...now, origins: [...now.origins, origin] });
          this.#changed();
        }
        return true;
      } finally {
        this.#asking.delete(key);
      }
    })();
    this.#asking.set(key, answer);
    return answer;
  }

  async #find(id: string): Promise<KeptConnection> {
    const connection = (await this.#store.list()).find((each) => each.id === id);
    if (connection === undefined) throw new Error("The plugin has no such connection.");
    return connection;
  }

  /**
   * What the plugin host reaches of the connections; `add` shows where to
   * add one, and `ask` asks the person whether one may reach another origin.
   */
  host(add: (service: Service) => void, ask: AskToAllow): HostConnections {
    return {
      list: async (): Promise<readonly Connection[]> =>
        (await this.#store.list()).map((each) => shownConnection(each, "device")),
      subscribe: (listener) => this.subscribe(listener),
      fetch: (request, signal) => this.#send(request, signal),
      add,
      allow: (id, origin) => this.allow(id, origin, ask),
    };
  }

  async #send(request: PluginRequest, signal: AbortSignal): Promise<Answer> {
    const connection = await this.#find(request.connection);
    const secret = readSecret(await this.#store.secret(connection.id));
    return sendRequest({
      connection,
      secret,
      request,
      fetch: this.#store.fetch,
      http: this.#store.http,
      signal,
    });
  }
}
