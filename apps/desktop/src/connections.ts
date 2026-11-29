// The person's connections in this app (ADR 0090), which every vault's
// plugins share: those kept on this device, by the backend, their secrets
// in the keychain, read as each request is sent; and those kept on the
// account's server, for the vault open, whose requests go through the
// server's relay, which alone holds their secrets. Listed for the
// Connections tab and for Nether's own plugins; a secret is never handed
// to a plugin. A Google token of the person's own client is refreshed here
// before it expires, and once more after a 401, and revoked when removed.
import {
  type Answer,
  type CheckProblem,
  type Checked,
  type ConnectionSecret,
  type GooglePlace,
  type KeptConnection,
  type PluginRequest,
  checkConnection,
  google,
  googleTokens,
  identify,
  isGoogle,
  isOrigin,
  needsRefresh,
  readSecret,
  refreshFields,
  revokeGoogle,
  sendRequest,
  shownConnection,
  writeSecret,
} from "@nether/integrations";
import type { Connection, Service } from "@nether/plugin-api";
import type { ConnectionStore } from "./backend.ts";
import type { HostConnections } from "./plugins/connections.ts";
import type { ConnectionInput, ServerConnections, ServerState } from "./serverConnections.ts";

/** The most origins a connection reaches, as the desktop's Go service and the server keep them. */
export const originLimit = 20;

/** Where a connection is kept: on this device, or on the account's server. */
export type Where = Connection["where"];

/** A connection as the hub lists it, with where it is kept. */
export interface ListedConnection extends KeptConnection {
  readonly where: Where;
}

/** A listed connection as its store keeps it, without where. */
function keptOf(connection: ListedConnection): KeptConnection {
  const { id, service, name, account, address, web, origins } = connection;
  return { id, service, name, account, address, web, origins };
}

/** Asks the person whether a connection may reach another origin; true when they allow it. */
export type AskToAllow = (connection: ListedConnection, origin: string) => Promise<boolean>;

export class ConnectionsHub {
  readonly #store: ConnectionStore | undefined;
  #server: ServerConnections | undefined;
  /** What the server last said, its connections shown while it cannot be reached. */
  #serverState: ServerState | undefined;
  readonly #listeners = new Set<() => void>();
  /** The questions being asked, by connection and origin, so a plugin asking twice asks once. */
  readonly #asking = new Map<string, Promise<boolean>>();
  /** The refreshes under way, by connection, so requests at once refresh its token once. */
  readonly #refreshing = new Map<string, Promise<ConnectionSecret>>();
  readonly #google: GooglePlace;

  /**
   * `store` keeps connections on this device; none in the web app, which
   * keeps them on its server. `place` is where Google is: a test's fake.
   */
  constructor(store?: ConnectionStore, place: GooglePlace = google) {
    this.#store = store;
    this.#google = place;
  }

  /** Whether this device keeps connections. */
  get device(): boolean {
    return this.#store !== undefined;
  }

  /** Whether `http:` addresses may be typed for the device, as on the desktop. */
  get http(): boolean {
    return this.#store?.http ?? false;
  }

  /** The device's fetch, Go's on the desktop, for connecting with the person's own client. */
  get fetch(): typeof fetch {
    return this.#device().fetch;
  }

  /** The account's server whose connections show, for the vault open; none for a vault of no workspace. */
  get server(): ServerConnections | undefined {
    return this.#server;
  }

  /** Shows the connections of another server, or of none. */
  useServer(server: ServerConnections | undefined): void {
    if (server?.base === this.#server?.base) return;
    this.#server = server;
    this.#serverState = undefined;
    this.#changed();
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

  /** Reads the server's connections again, as after a connection made in the browser, and tells of it. */
  serverChanged(): Promise<void> {
    return this.#changedOnServer();
  }

  /** Tells of a change made on the server, once what it keeps is read again. */
  async #changedOnServer(): Promise<void> {
    await this.serverState().catch(() => undefined);
    this.#changed();
  }

  /** The connections kept on this device. */
  async onDevice(): Promise<readonly ListedConnection[]> {
    if (this.#store === undefined) return [];
    return (await this.#store.list()).map((each) => ({ ...each, where: "device" as const }));
  }

  /** What the server says of its connections, read again; rejects when it cannot be reached. */
  async serverState(): Promise<ServerState | undefined> {
    const server = this.#server;
    if (server === undefined) return undefined;
    const state = await server.state();
    if (server === this.#server) this.#serverState = state;
    return state;
  }

  /** The server's connections as last listed: none while it turned integrations off. */
  #lastOnServer(): readonly ListedConnection[] {
    const state = this.#serverState;
    if (state?.on !== true) return [];
    return state.connections.map((each) => ({ ...each, where: "server" as const }));
  }

  /** The server's connections, or as last listed when it cannot be reached. */
  async #onServer(): Promise<readonly ListedConnection[]> {
    if (this.#server !== undefined) await this.serverState().catch(() => undefined);
    return this.#lastOnServer();
  }

  /** Every connection, this device's and then the server's. */
  async list(): Promise<readonly ListedConnection[]> {
    return [...(await this.onDevice()), ...(await this.#onServer())];
  }

  #device(): ConnectionStore {
    if (this.#store === undefined) throw new Error("This app keeps no connections on the device.");
    return this.#store;
  }

  #onTheServer(): ServerConnections {
    if (this.#server === undefined)
      throw new Error("This vault has no server to keep connections.");
    return this.#server;
  }

  /** Checks a connection before it is kept on the device; undefined when it works. */
  async check(
    connection: KeptConnection,
    secret: ConnectionSecret,
  ): Promise<CheckProblem | undefined> {
    const store = this.#device();
    return await checkConnection(connection, secret, store.fetch, store.http);
  }

  /** Checks a connection before it is kept on the device, and learns whom it acts as, as GitHub's login. */
  async identify(connection: KeptConnection, secret: ConnectionSecret): Promise<Checked> {
    const store = this.#device();
    return await identify(connection, secret, store.fetch, store.http);
  }

  /** Keeps a connection on the device with its secret, a new one when its ID is empty; gives it as kept. */
  async add(connection: KeptConnection, secret: ConnectionSecret): Promise<KeptConnection> {
    const store = this.#device();
    const kept = await store.save(connection);
    try {
      await store.setSecret(kept.id, writeSecret(secret));
    } catch (error) {
      // A connection without its secret would reach nothing.
      await store.remove(kept.id);
      throw error;
    }
    this.#changed();
    return kept;
  }

  /** Adds a connection on the server, which checks it at the service first and seals its secret. */
  async addOnServer(input: ConnectionInput): Promise<KeptConnection> {
    const kept = await this.#onTheServer().add(input);
    await this.#changedOnServer();
    return kept;
  }

  /** Renames a connection, where it is kept. */
  async rename(connection: ListedConnection, name: string): Promise<void> {
    if (connection.where === "server") {
      await this.#onTheServer().rename(connection.id, name);
      await this.#changedOnServer();
      return;
    }
    await this.#device().save({ ...keptOf(connection), name });
    this.#changed();
  }

  /** Forgets a connection, and its secret leaves the keychain, or the server. */
  async remove(connection: Pick<ListedConnection, "id" | "where">): Promise<void> {
    if (connection.where === "server") {
      await this.#onTheServer().remove(connection.id);
      await this.#changedOnServer();
      return;
    }
    const store = this.#device();
    const kept = (await store.list()).find((each) => each.id === connection.id);
    if (kept !== undefined && isGoogle(kept.service)) {
      // A token of the person's own client is revoked at Google; gone or not, the connection goes.
      const secret = readSecret(await store.secret(kept.id));
      await revokeGoogle(this.#google, secret, store.fetch).catch(() => undefined);
    }
    await store.remove(connection.id);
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
    const http = connection.where === "device" ? this.http : this.#serverState?.http;
    if (!isOrigin(origin) || !(origin.startsWith("https:") || http === true)) {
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
        if (connection.where === "server") {
          await this.#onTheServer().allow(id, origin);
          await this.#changedOnServer();
          return true;
        }
        // As it is now, which may have changed while the person was asked.
        const now = keptOf(await this.#find(id));
        if (now.origins.includes(origin)) return true;
        await this.#device().save({ ...now, origins: [...now.origins, origin] });
        this.#changed();
        return true;
      } finally {
        this.#asking.delete(key);
      }
    })();
    this.#asking.set(key, answer);
    return answer;
  }

  /** A connection by its ID: the device's, or the server's as last listed, else as listed anew. */
  async #find(id: string): Promise<ListedConnection> {
    const device = (await this.onDevice()).find((each) => each.id === id);
    if (device !== undefined) return device;
    const known = this.#lastOnServer().find((each) => each.id === id);
    const server = known ?? (await this.#onServer()).find((each) => each.id === id);
    if (server === undefined) throw new Error("The plugin has no such connection.");
    return server;
  }

  /**
   * What the plugin host reaches of the connections; `add` shows where to
   * add one, and `ask` asks the person whether one may reach another origin.
   */
  host(add: (service: Service) => void, ask: AskToAllow): HostConnections {
    return {
      list: async (): Promise<readonly Connection[]> =>
        (await this.list()).map((each) => shownConnection(each, each.where)),
      subscribe: (listener) => this.subscribe(listener),
      fetch: (request, signal) => this.#send(request, signal),
      add,
      allow: (id, origin) => this.allow(id, origin, ask),
    };
  }

  async #send(request: PluginRequest, signal: AbortSignal): Promise<Answer> {
    const { where, ...connection } = await this.#find(request.connection);
    // The server's relay adds a secret it keeps; the device's is read here, and sent through Go.
    if (where === "server") return this.#onTheServer().fetch(request, signal);
    const store = this.#device();
    const kept = readSecret(await store.secret(connection.id));
    const send = (secret: ConnectionSecret) =>
      sendRequest({
        connection,
        secret,
        request,
        fetch: store.fetch,
        http: store.http,
        signal,
      });
    if (!refreshes(connection, kept)) return send(kept);
    const secret = needsRefresh(kept) ? await this.#refresh(connection.id, kept) : kept;
    const answer = await send(secret);
    // Refused, a token that refreshes is refreshed once, and asked again.
    if (answer.status !== 401) return answer;
    return send(await this.#refresh(connection.id, secret));
  }

  /**
   * A new token for a connection of the person's own Google client, kept in
   * the keychain; one refresh at a time for each connection, and none when
   * another request refreshed it already.
   */
  #refresh(id: string, secret: ConnectionSecret): Promise<ConnectionSecret> {
    const under = this.#refreshing.get(id);
    if (under !== undefined) return under;
    const store = this.#device();
    const refreshing = (async () => {
      const now = readSecret(await store.secret(id));
      if (now.token !== secret.token) return now;
      const { refresh, clientId, clientSecret } = now;
      if (refresh === undefined || clientId === undefined || clientSecret === undefined) return now;
      const tokens = await googleTokens(
        this.#google,
        { id: clientId, secret: clientSecret },
        refreshFields(refresh),
        store.fetch,
      );
      const next: ConnectionSecret = {
        ...now,
        token: tokens.token,
        ...(tokens.refresh === undefined ? {} : { refresh: tokens.refresh }),
        ...(tokens.expires === undefined ? {} : { expires: tokens.expires }),
      };
      await store.setSecret(id, writeSecret(next));
      return next;
    })().finally(() => {
      this.#refreshing.delete(id);
    });
    this.#refreshing.set(id, refreshing);
    return refreshing;
  }
}

/** Whether a connection's token is the person's own Google client's, which the app refreshes. */
function refreshes(connection: KeptConnection, secret: ConnectionSecret): boolean {
  return (
    isGoogle(connection.service) &&
    secret.refresh !== undefined &&
    secret.clientId !== undefined &&
    secret.clientSecret !== undefined
  );
}
