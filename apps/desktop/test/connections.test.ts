// The person's connections and Nether's integrations (ADR 0090): the hub
// keeps connections with their secrets apart and sends plugins' requests
// with them; the host lets Nether's own plugins, run apart, reach the
// connections their manifests ask for, and keep a store on the device;
// a plugin from a vault that asks for a connection does not run; and a
// daily note's day is read back from its path.
import type { KeptConnection } from "@nether/integrations";
import {
  type Plugin,
  type PluginContext,
  definePlugin,
  portTransport,
  startPlugin,
} from "@nether/plugin-api";
import { MemoryFiles, MemoryStore, Vault } from "@nether/storage";
import { afterEach, describe, expect, it } from "vitest";
import type { ConnectionStore } from "../src/backend.ts";
import { ConnectionsHub, originLimit } from "../src/connections.ts";
import { CheckFailed, ServerConnections } from "../src/serverConnections.ts";
import { checkText, connectionLine, hasForm } from "../src/ConnectionsSettings.tsx";
import { dayOfName, dayOfNote } from "../src/noteDay.ts";
import { BlockRegistry } from "../src/plugins/blocks.ts";
import { CodeBlockRegistry } from "../src/plugins/codeBlocks.ts";
import { PluginStoreAccess, refusedConnections, storeLimit } from "../src/plugins/connections.ts";
import { readFolders } from "../src/plugins/folders.ts";
import type { FrameOpener, FrameRequest } from "../src/plugins/frame.ts";
import { PluginHost } from "../src/plugins/host.ts";
import { LayoutRegistry } from "../src/plugins/layouts.ts";
import { PanelRegistry } from "../src/plugins/panels.ts";
import { PropertyTypeRegistry } from "../src/plugins/propertyTypes.ts";
import { PropertyChangeRegistry } from "../src/plugins/propertyChanges.ts";
import { CommandRegistry } from "../src/plugins/registry.ts";
import { isOn } from "../src/plugins/state.ts";
import { ViewRegistry } from "../src/plugins/views.ts";
import { defaultSettings } from "../src/templates.ts";

const feedUrl = "https://calendar.example.org/private-abc123/basic.ics";
const ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";

/** Connections kept in memory, with a fetch that answers from a list and records each request. */
function memoryStore(answers: (() => Response)[] = []) {
  let kept: KeptConnection[] = [];
  const secrets = new Map<string, string>();
  const sent: { url: string; authorization: string | null }[] = [];
  let next = 0;
  const store: ConnectionStore = {
    list: () => Promise.resolve(kept.map((each) => ({ ...each }))),
    save(connection) {
      const made = connection.id === "" ? { ...connection, id: `c${String(++next)}` } : connection;
      kept = [...kept.filter((each) => each.id !== made.id), made];
      return Promise.resolve(made);
    },
    setSecret(id, secret) {
      if (id === "refuse") return Promise.reject(new Error("The keychain is locked."));
      secrets.set(id, secret);
      return Promise.resolve();
    },
    secret: (id) => Promise.resolve(secrets.get(id) ?? ""),
    remove(id) {
      kept = kept.filter((each) => each.id !== id);
      secrets.delete(id);
      return Promise.resolve();
    },
    fetch: (input, init) => {
      sent.push({
        url: input instanceof URL ? input.href : typeof input === "string" ? input : input.url,
        authorization: new Headers(init?.headers).get("authorization"),
      });
      const answer = answers.shift();
      return answer === undefined ? Promise.reject(new Error(feedUrl)) : Promise.resolve(answer());
    },
    http: true,
  };
  return { store, secrets, sent };
}

/** A CalDAV account, as the Connections tab makes one. */
function caldav(): KeptConnection {
  return {
    id: "",
    service: "caldav",
    name: "Home",
    account: "ada",
    address: "https://dav.example.org/dav/",
    web: "",
    origins: ["https://dav.example.org"],
  };
}

function feed(): KeptConnection {
  return {
    id: "",
    service: "ics",
    name: "Work",
    account: "ada",
    address: "calendar.example.org",
    web: "",
    origins: ["https://calendar.example.org"],
  };
}

describe("ConnectionsHub", () => {
  it("keeps a connection with its secret apart, and tells who listens", async () => {
    const { store, secrets } = memoryStore([() => new Response(ics)]);
    const hub = new ConnectionsHub(store);
    let told = 0;
    const stop = hub.subscribe(() => {
      told++;
    });
    expect(hub.http).toBe(true);
    expect(await hub.check(feed(), { address: feedUrl })).toBeUndefined();
    const kept = await hub.add(feed(), { address: feedUrl, user: "ada", password: "p" });
    expect(kept.id).toBe("c1");
    expect(JSON.parse(secrets.get("c1") ?? "{}")).toEqual({
      address: feedUrl,
      user: "ada",
      password: "p",
    });
    await hub.rename({ ...kept, where: "device" }, "Office");
    expect((await hub.list()).map((each) => each.name)).toEqual(["Office"]);
    stop();
    await hub.remove({ id: kept.id, where: "device" });
    expect(await hub.list()).toEqual([]);
    expect(told).toBe(2);
  });

  it("checks a GitHub token and learns whom it acts as, before keeping it", async () => {
    const { store, sent } = memoryStore([() => Response.json({ login: "octocat" })]);
    const hub = new ConnectionsHub(store);
    const token = {
      id: "",
      service: "github" as const,
      name: "",
      account: "",
      address: "https://api.github.com/",
      web: "github.com",
      origins: ["https://api.github.com"],
    };
    expect(await hub.identify(token, { token: "t0ken" })).toEqual({ account: "octocat" });
    expect(sent).toEqual([{ url: "https://api.github.com/user", authorization: "Bearer t0ken" }]);
  });

  it("forgets a connection whose secret the keychain would not keep", async () => {
    const { store } = memoryStore();
    store.save = (connection) => Promise.resolve({ ...connection, id: "refuse" });
    const hub = new ConnectionsHub(store);
    await expect(hub.add(feed(), { address: feedUrl })).rejects.toThrow("The keychain is locked.");
    expect(await hub.list()).toEqual([]);
  });

  it("gives the host connections as plugins see them, and sends with the secret", async () => {
    const { store, sent } = memoryStore([() => new Response(ics)]);
    const hub = new ConnectionsHub(store);
    const asked: string[] = [];
    const host = hub.host(
      (service) => asked.push(service),
      () => Promise.resolve(false),
    );
    await hub.add(feed(), { address: feedUrl, user: "ada", password: "p" });
    expect(await host.list()).toEqual([
      {
        id: "c1",
        service: "ics",
        name: "Work",
        account: "ada",
        address: "calendar.example.org",
        where: "device",
      },
    ]);
    const answer = await host.fetch(
      { connection: "c1", url: "", method: "GET", headers: {}, as: "text" },
      new AbortController().signal,
    );
    expect(answer.text).toBe(ics);
    expect(sent).toEqual([{ url: feedUrl, authorization: `Basic ${btoa("ada:p")}` }]);
    await expect(
      host.fetch(
        { connection: "c9", url: "", method: "GET", headers: {}, as: "text" },
        new AbortController().signal,
      ),
    ).rejects.toThrow("The plugin has no such connection.");
    host.add("ics");
    expect(asked).toEqual(["ics"]);
  });

  it("lets a CalDAV connection reach another origin once the person allows it, asking once", async () => {
    const { store } = memoryStore();
    const hub = new ConnectionsHub(store);
    let told = 0;
    hub.subscribe(() => {
      told++;
    });
    const account = await hub.add(caldav(), { user: "ada", password: "p" });
    const icsFeed = await hub.add(feed(), { address: feedUrl });
    const questions: string[] = [];
    const answers = [true, false];
    const ask = (connection: KeptConnection, origin: string) => {
      questions.push(`${connection.name} ${origin}`);
      return Promise.resolve(answers.shift() ?? false);
    };
    const other = "https://p42-caldav.example.org";
    told = 0;
    // A plugin asking twice at once asks the person once.
    expect(
      await Promise.all([hub.allow(account.id, other, ask), hub.allow(account.id, other, ask)]),
    ).toEqual([true, true]);
    expect(questions).toEqual([`Home ${other}`]);
    expect((await hub.list()).find((each) => each.id === account.id)?.origins).toEqual([
      "https://dav.example.org",
      other,
    ]);
    expect(told).toBe(1);
    // An origin it may reach is allowed at once; one the person refuses is not kept.
    expect(await hub.allow(account.id, other, ask)).toBe(true);
    expect(await hub.allow(account.id, "https://elsewhere.example.org", ask)).toBe(false);
    expect(questions).toHaveLength(2);
    expect(told).toBe(1);
    await expect(hub.allow(icsFeed.id, other, ask)).rejects.toThrow(
      "Only a CalDAV connection may reach another origin.",
    );
    await expect(hub.allow(account.id, `${other}/path`, ask)).rejects.toThrow(
      "is not an origin the app reaches.",
    );
    await expect(hub.allow("c9", other, ask)).rejects.toThrow("The plugin has no such connection.");
    const full = await hub.add(
      {
        ...caldav(),
        origins: Array.from(
          { length: originLimit },
          (_, at) => `https://p${String(at)}.example.org`,
        ),
      },
      { user: "ada", password: "p" },
    );
    await expect(hub.allow(full.id, other, ask)).rejects.toThrow(
      "A connection reaches 20 origins at most.",
    );
  });

  it("allows http origins only where the device reaches them", async () => {
    const { store } = memoryStore();
    const hub = new ConnectionsHub({ ...store, http: false });
    const account = await hub.add(caldav(), { user: "ada", password: "p" });
    await expect(
      hub.allow(account.id, "http://dav.example.org", () => Promise.resolve(true)),
    ).rejects.toThrow("is not an origin the app reaches.");
  });
});

/** A Nether server's integrations, answering as its routes do, and what it heard. */
function fakeServer() {
  let connections = [
    {
      id: "s1",
      service: "caldav",
      name: "Team",
      account: "ada",
      address: "https://dav.example.org/dav/",
      web: "",
      origins: ["https://dav.example.org"],
    },
  ];
  const heard: { method: string; path: string; authorization: string | null; body: unknown }[] = [];
  let down = false;
  const json = (status: number, body?: unknown) =>
    Promise.resolve(
      body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
    );
  const fetcher: typeof fetch = async (input, init) => {
    if (down) throw new TypeError("Failed to fetch");
    const url = new URL(
      input instanceof URL ? input.href : typeof input === "string" ? input : input.url,
    );
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    heard.push({
      method,
      path: url.pathname,
      authorization: new Headers(init?.headers).get("authorization"),
      body,
    });
    const id = url.pathname.split("/")[4] ?? "";
    if (method === "GET")
      return json(200, { on: true, keepsConnections: true, http: false, connections });
    if (url.pathname === "/api/integrations/connections") {
      const asked = body as { address: string; name: string };
      if (asked.address.includes("page")) {
        return json(422, {
          message: "That address gives no calendar in iCal format.",
          problem: { problem: "notCalendar" },
        });
      }
      const made = {
        id: "s2",
        service: "ics",
        name: asked.name === "" ? "calendar.example.org" : asked.name,
        account: "",
        address: "calendar.example.org",
        web: "",
        origins: ["https://calendar.example.org"],
      };
      connections = [...connections, made];
      return json(201, made);
    }
    if (url.pathname.endsWith("/fetch")) {
      return id === "s1"
        ? json(200, { status: 207, headers: { dav: "1" }, text: "<multistatus/>" })
        : json(502, { message: "https://dav.example.org could not be reached." });
    }
    if (url.pathname.endsWith("/origins")) {
      const { origin } = body as { origin: string };
      connections = connections.map((each) =>
        each.id === id ? { ...each, origins: [...each.origins, origin] } : each,
      );
      return json(
        200,
        connections.find((each) => each.id === id),
      );
    }
    if (method === "PATCH") {
      connections = connections.map((each) =>
        each.id === id ? { ...each, name: (body as { name: string }).name } : each,
      );
      return json(
        200,
        connections.find((each) => each.id === id),
      );
    }
    if (method === "DELETE") {
      connections = connections.filter((each) => each.id !== id);
      return json(204);
    }
    return json(404, { message: "Not found." });
  };
  return {
    server: new ServerConnections(fetcher, "https://nether.example.org", () =>
      Promise.resolve("t1"),
    ),
    heard,
    set down(value: boolean) {
      down = value;
    },
  };
}

describe("ConnectionsHub, with the account's server", () => {
  it("lists the server's beside the device's, adds, renames and removes them there", async () => {
    const { store } = memoryStore();
    const hub = new ConnectionsHub(store);
    await hub.add(feed(), { address: feedUrl });
    const fake = fakeServer();
    let told = 0;
    hub.subscribe(() => {
      told++;
    });
    hub.useServer(fake.server);
    hub.useServer(fake.server);
    expect(told).toBe(1);
    expect(hub.server?.host).toBe("nether.example.org");
    expect((await hub.list()).map((each) => [each.id, each.where])).toEqual([
      ["c1", "device"],
      ["s1", "server"],
    ]);
    const made = await hub.addOnServer({
      service: "ics",
      name: "Work",
      address: "https://calendar.example.org/private/basic.ics",
    });
    expect(made.id).toBe("s2");
    await expect(
      hub.addOnServer({ service: "ics", name: "", address: "https://calendar.example.org/page" }),
    ).rejects.toBeInstanceOf(CheckFailed);
    await hub.rename({ ...made, where: "server" }, "Office");
    await hub.remove({ id: "s1", where: "server" });
    expect((await hub.list()).map((each) => [each.name, each.where])).toEqual([
      ["Work", "device"],
      ["Office", "server"],
    ]);
    // Every request with the account's session.
    expect(new Set(fake.heard.map((each) => each.authorization))).toEqual(new Set(["Bearer t1"]));
    expect(
      fake.heard.filter((each) => each.method !== "GET").map((each) => [each.method, each.path]),
    ).toEqual([
      ["POST", "/api/integrations/connections"],
      ["POST", "/api/integrations/connections"],
      ["PATCH", "/api/integrations/connections/s2"],
      ["DELETE", "/api/integrations/connections/s1"],
    ]);
    // Unreached, the server's show as last listed; with no server, none.
    fake.down = true;
    expect((await hub.list()).map((each) => each.id)).toEqual(["c1", "s2"]);
    await expect(hub.serverState()).rejects.toThrow("cannot be reached");
    hub.useServer(undefined);
    expect((await hub.list()).map((each) => each.id)).toEqual(["c1"]);
  });

  it("sends a server connection's requests through its relay, never with a secret, and asks before another origin", async () => {
    const hub = new ConnectionsHub();
    const fake = fakeServer();
    hub.useServer(fake.server);
    expect(hub.device).toBe(false);
    const asked: string[] = [];
    const host = hub.host(
      () => undefined,
      (connection, origin) => {
        asked.push(`${connection.where} ${connection.name} ${origin}`);
        return Promise.resolve(true);
      },
    );
    expect(await host.list()).toEqual([
      {
        id: "s1",
        service: "caldav",
        name: "Team",
        account: "ada",
        address: "https://dav.example.org/dav/",
        where: "server",
      },
    ]);
    const answer = await host.fetch(
      { connection: "s1", url: "", method: "PROPFIND", headers: { depth: "0" }, as: "text" },
      new AbortController().signal,
    );
    expect(answer).toEqual({ status: 207, headers: { dav: "1" }, text: "<multistatus/>" });
    const relayed = fake.heard.find((each) => each.path.endsWith("/fetch"));
    expect(relayed).toMatchObject({
      method: "POST",
      path: "/api/integrations/connections/s1/fetch",
      body: { url: "", method: "PROPFIND", headers: { depth: "0" }, as: "text" },
    });
    // The server's https origin, asked once and kept there; an http one, which this server reaches not, refused.
    expect(await host.allow("s1", "https://p1.example.org")).toBe(true);
    expect(await host.allow("s1", "https://p1.example.org")).toBe(true);
    expect(asked).toEqual(["server Team https://p1.example.org"]);
    await expect(host.allow("s1", "http://p2.example.org")).rejects.toThrow(
      "is not an origin the app reaches.",
    );
    await expect(
      host.fetch(
        { connection: "s9", url: "", method: "GET", headers: {}, as: "text" },
        new AbortController().signal,
      ),
    ).rejects.toThrow("The plugin has no such connection.");
    await expect(hub.check(feed(), { address: feedUrl })).rejects.toThrow(
      "This app keeps no connections on the device.",
    );
  });

  it("starts connecting through the admin's app, and reads how the start stands", async () => {
    const asked: string[] = [];
    const answers: unknown[] = [
      { id: "st1", address: "https://github.com/login/oauth/authorize?state=x" },
      { status: "asking" },
      { status: "connected", connection: "s9" },
      { status: "odd" },
    ];
    const server = new ServerConnections(
      (input, init) => {
        asked.push(
          `${init?.method ?? "GET"} ${new URL(input instanceof Request ? input.url : input).pathname}`,
        );
        return Promise.resolve(Response.json(answers.shift() ?? {}));
      },
      "https://nether.example.org",
      () => Promise.resolve("t1"),
    );
    expect(await server.start("github")).toEqual({
      id: "st1",
      address: "https://github.com/login/oauth/authorize?state=x",
    });
    expect(await server.startState("st1")).toEqual({ status: "asking" });
    expect(await server.startState("st1")).toEqual({ status: "connected", connection: "s9" });
    expect(await server.startState("st1")).toEqual({ status: "failed" });
    await expect(server.start("github")).rejects.toThrow("nether.example.org");
    expect(asked.slice(0, 2)).toEqual([
      "POST /api/integrations/github/start",
      "GET /api/integrations/starts/st1",
    ]);
  });

  it("says why the server would not, in its words or the app's", async () => {
    const gone = new ServerConnections(
      () => Promise.reject(new TypeError("offline")),
      "https://nether.example.org",
      () => Promise.resolve(""),
    );
    await expect(gone.state()).rejects.toThrow("offline");
    const odd = new ServerConnections(
      () => Promise.resolve(new Response("<html>", { status: 500 })),
      "https://nether.example.org",
      () => Promise.resolve(""),
    );
    await expect(odd.remove("s1")).rejects.toThrow("500");
    await expect(odd.add({ service: "ics", name: "", address: "x" })).rejects.toThrow("500");
    const hub = new ConnectionsHub();
    await expect(hub.addOnServer({ service: "ics", name: "", address: "x" })).rejects.toThrow(
      "This vault has no server to keep connections.",
    );
    expect(await hub.serverState()).toBeUndefined();
  });
});

describe("the Connections tab's words", () => {
  it("say what each connection is, and why one did not check, a feed's or a server's", () => {
    expect(connectionLine({ ...feed(), account: "" })).toBe("ICS feed at calendar.example.org.");
    expect(
      connectionLine({
        ...caldav(),
        origins: ["https://dav.example.org", "https://p1.example.org", "https://p2.example.org"],
      }),
    ).toBe(
      "CalDAV at https://dav.example.org/dav/. Also reaches p1.example.org and p2.example.org. As ada.",
    );
    expect(checkText({ problem: "status", status: 404 })).toBe(
      "The feed answered 404, not a calendar.",
    );
    expect(checkText({ problem: "status", status: 405 }, "caldav")).toBe(
      "The server answered 405, not as a CalDAV server does.",
    );
    expect(checkText({ problem: "unauthorized" }, "caldav")).toBe(
      "The server refused the user name or password.",
    );
    expect(checkText({ problem: "unreachable", message: "No." }, "caldav")).toBe(
      "The server could not be reached: No.",
    );
    expect(checkText({ problem: "notCalendar" })).toBe(
      "That address gives no calendar in iCal format.",
    );
    expect([hasForm("ics"), hasForm("caldav"), hasForm("github"), hasForm(undefined)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(
      connectionLine({
        id: "g1",
        service: "github",
        name: "GitHub (octocat)",
        account: "octocat",
        address: "https://api.github.com/",
        web: "github.com",
        origins: ["https://api.github.com"],
      }),
    ).toBe("GitHub at github.com. As octocat.");
  });
});

async function vaultWith(files: Readonly<Record<string, string>> = {}): Promise<Vault> {
  const vault = new Vault(new MemoryFiles({ "a.md": "A", ...files }), new MemoryStore());
  await vault.open();
  return vault;
}

describe("PluginStoreAccess", () => {
  it("keeps JSON by key in the vault's index, in turn, and forgets it all when empty", async () => {
    const vault = await vaultWith();
    const store = new PluginStoreAccess(() => vault.settings, "calendar");
    expect(await store.get("feed")).toBeUndefined();
    await Promise.all([store.set("a", 1), store.set("b", { c: [true, null] })]);
    expect(await store.keys()).toEqual(["a", "b"]);
    expect(await store.get("b")).toEqual({ c: [true, null] });
    await store.delete("a");
    await store.delete("missing");
    expect(await store.keys()).toEqual(["b"]);
    await store.delete("b");
    expect(await vault.settings.setting("plugin-store/calendar")).toBeUndefined();
    // Another plugin keeps its own.
    expect(await new PluginStoreAccess(() => vault.settings, "other").keys()).toEqual([]);
  });

  it("refuses more than its limit, and reads nothing from what does not read", async () => {
    const vault = await vaultWith();
    const store = new PluginStoreAccess(() => vault.settings, "calendar");
    await expect(store.set("big", "x".repeat(storeLimit))).rejects.toThrow(
      "A plugin keeps 5 MB at most on the device for a vault.",
    );
    // The next change still happens, after the one that failed.
    await store.set("small", 1);
    expect(await store.keys()).toEqual(["small"]);
    await vault.settings.setSetting("plugin-store/calendar", new TextEncoder().encode("{"));
    expect(await store.keys()).toEqual([]);
    await vault.settings.setSetting("plugin-store/calendar", new TextEncoder().encode("[1]"));
    expect(await store.get("small")).toBeUndefined();
    const none = new PluginStoreAccess(() => undefined, "calendar");
    await expect(none.get("a")).rejects.toThrow("No vault is open for the plugin.");
  });
});

/** A calendar-like plugin's manifest, asking for ICS feeds. */
const integration = {
  id: "feeds",
  name: "Feeds",
  version: "1.0.0",
  api: "^0.1.1",
  permissions: ["connection:ics"],
  contributes: { commands: [{ id: "read", name: "Read" }] },
};

describe("PluginHost, a built-in plugin that runs apart", () => {
  /** Opens a frame that runs `plugin` at the other end of a port, as the frame's worker would. */
  function frames(plugin: Plugin) {
    const opened: FrameRequest[] = [];
    const open: FrameOpener = (request) => {
      opened.push(request);
      const { port1, port2 } = new MessageChannel();
      void startPlugin(plugin, portTransport(port2));
      return {
        port: port1,
        close() {
          port1.close();
          port2.close();
        },
      };
    };
    return { open, opened };
  }

  const registries = () => ({
    commands: new CommandRegistry(),
    codeBlocks: new CodeBlockRegistry(),
    blocks: new BlockRegistry(),
    panels: new PanelRegistry(),
    views: new ViewRegistry(),
    layouts: new LayoutRegistry(),
    propertyTypes: new PropertyTypeRegistry(),
    propertyChanges: new PropertyChangeRegistry(),
  });

  let close: (() => void) | undefined;
  afterEach(() => {
    close?.();
    close = undefined;
  });

  /** Runs `use` with the plugin's context, through a host with a hub and a vault's store. */
  async function withPlugin(
    manifest: unknown,
    use: (context: PluginContext) => Promise<void>,
    answers: (() => Response)[] = [],
  ) {
    const { store, sent } = memoryStore(answers);
    const hub = new ConnectionsHub(store);
    await hub.add({ ...feed(), id: "" }, { address: feedUrl });
    await hub.add(
      {
        ...feed(),
        service: "github",
        name: "GitHub",
        origins: ["https://api.github.com"],
      },
      { token: "t" },
    );
    await hub.add(caldav(), { user: "ada", password: "p" });
    const vault = await vaultWith();
    const added: string[] = [];
    const allowed: string[] = [];
    let result: unknown;
    const plugin = definePlugin({
      async activate(context) {
        await context.commands.register("read", async () => {
          try {
            await use(context);
            result = "done";
          } catch (error) {
            result = error instanceof Error ? error.message : String(error);
          }
        });
      },
    });
    const frame = frames(plugin);
    const commands = new CommandRegistry();
    const host = new PluginHost(
      { ...registries(), commands },
      {
        language: "en",
        direction: "ltr",
        openFrame: frame.open,
        connections: hub.host(
          (service) => added.push(service),
          (connection, origin) => {
            allowed.push(`${connection.id} ${origin}`);
            return Promise.resolve(true);
          },
        ),
        settings: () => vault.settings,
      },
    );
    close = () => {
      host.close();
    };
    const code = () => Promise.resolve("the calendar's module");
    expect(host.add({ manifest, apart: code, off: true })).toEqual([]);
    expect(commands.get("feeds:read")?.fromVault).toBeUndefined();
    commands.get("feeds:read")?.run();
    await expect.poll(() => result).toBeDefined();
    return { result, sent, added, allowed, opened: frame.opened, hub, vault };
  }

  it("runs in a frame with the app's code, and reaches only the connections it asked for", async () => {
    let listed: unknown;
    const { result, sent, added, opened } = await withPlugin(
      integration,
      async (context) => {
        listed = (await context.connections.list()).map((each) => each.service);
        await context.connections.add("ics");
        const answer = await context.http.fetch({ connection: "c1" });
        listed = [listed, answer.status, answer.text];
      },
      [() => new Response(ics, { status: 200 })],
    );
    expect(result).toBe("done");
    expect(opened.map(({ code, network }) => [code, network])).toEqual([
      ["the calendar's module", false],
    ]);
    expect(listed).toEqual([["ics"], 200, ics]);
    expect(added).toEqual(["ics"]);
    expect(sent).toEqual([{ url: feedUrl, authorization: null }]);
  });

  it("refuses a connection of a service it did not ask for, and a header only the app sets", async () => {
    for (const [use, message] of [
      [
        (context: PluginContext) => context.http.fetch({ connection: "c2" }),
        "The plugin has no such connection.",
      ],
      [
        (context: PluginContext) =>
          context.http.fetch({ connection: "c1", headers: { Authorization: "Bearer x" } }),
        "Only the app sets the header Authorization.",
      ],
      [
        (context: PluginContext) => context.connections.add("github"),
        'The plugin did not ask for connections to "github".',
      ],
    ] as const) {
      const { result } = await withPlugin(integration, async (context) => {
        await use(context);
      });
      expect(result).toBe(message);
    }
  });

  it("asks the person to let a CalDAV connection it asked for reach another origin", async () => {
    const other = "https://p42-caldav.example.org";
    const asked: unknown[] = [];
    const { result, allowed } = await withPlugin(
      { ...integration, api: "^0.1.2", permissions: ["connection:caldav"] },
      async (context) => {
        const [account] = await context.connections.list();
        if (account === undefined) throw new Error("No account.");
        asked.push(await context.connections.allow(account.id, other));
        // The feed is not a service it asked for, so it has no such connection.
        await context.connections.allow("c1", other);
      },
    );
    expect(asked).toEqual([true]);
    expect(allowed).toEqual([`c3 ${other}`]);
    expect(result).toBe("The plugin has no such connection.");
  });

  it("refuses connections to a plugin that asked for none", async () => {
    const { result } = await withPlugin({ ...integration, permissions: [] }, async (context) => {
      await context.connections.list();
    });
    expect(result).toBe("The plugin did not ask for any connection.");
  });

  it("hears when the connections change, and keeps a store on the device", async () => {
    let heard = 0;
    const { result, hub, vault } = await withPlugin(integration, async (context) => {
      await context.connections.onChange((each) => {
        heard = each.length;
      });
      await context.store.set("feed", { read: 1 });
      if (JSON.stringify(await context.store.get("feed")) !== '{"read":1}') {
        throw new Error("The store did not keep it.");
      }
      if ((await context.store.keys()).join() !== "feed") throw new Error("No keys.");
      await context.store.delete("feed");
      if ((await context.store.get("feed")) !== undefined) throw new Error("Not forgotten.");
    });
    expect(result).toBe("done");
    await hub.add({ ...feed(), name: "Home" }, { address: feedUrl });
    // Both feeds, and not the GitHub connection.
    await expect.poll(() => heard).toBe(2);
    expect(await vault.settings.setting("plugin-store/feeds")).toBeUndefined();
  });

  it("does not run a plugin from a vault that asks for a connection", async () => {
    const host = new PluginHost(registries(), { language: "en", direction: "ltr" });
    expect(host.addFolder({ manifest: integration, code: "" })).toEqual([
      "It asks for connection:ics, which only Nether's own plugins may use for now.",
    ]);
    expect(refusedConnections({ permissions: ["vault:read"] })).toBeUndefined();
    expect(refusedConnections({ permissions: ["connection:ics", "connection:github"] })).toBe(
      "It asks for connection:ics and connection:github, which only Nether's own plugins may use for now.",
    );
    const vault = await vaultWith({
      ".nether/plugins/feeds/manifest.json": JSON.stringify(integration),
      ".nether/plugins/feeds/main.js": "export default {}",
    });
    const [entry] = await readFolders(vault, new Set());
    expect(entry?.problems).toEqual([
      "It asks for connection:ics, which only Nether's own plugins may use for now.",
    ]);
  });

  it("starts an integration off until the vault turns it on", () => {
    expect(isOn({ on: {} }, "calendar", true)).toBe(false);
    expect(isOn({ on: { calendar: true } }, "calendar", true)).toBe(true);
    expect(isOn({ on: {} }, "tags")).toBe(true);
  });
});

describe("dayOfNote", () => {
  it("reads a daily note's day back from its path by the vault's format", () => {
    expect(dayOfNote("2026-11-17.md", defaultSettings.day)).toBe("2026-11-17");
    expect(dayOfNote("Ideas.md", defaultSettings.day)).toBeUndefined();
    expect(dayOfNote("2026-02-30.md", defaultSettings.day)).toBeUndefined();
    expect(dayOfNote("2026-11-17.canvas", defaultSettings.day)).toBeUndefined();
    const journal = { ...defaultSettings.day, folder: "Journal", format: "YYYY/MM/YYYY-MM-DD" };
    expect(dayOfNote("Journal/2026/11/2026-11-17.md", journal)).toBe("2026-11-17");
    expect(dayOfNote("journal/2026/11/2026-11-17.md", journal)).toBe("2026-11-17");
    expect(dayOfNote("Notes/2026/11/2026-11-17.md", journal)).toBeUndefined();
  });

  it("reads names, ordinals, two-digit years and literal text, checked by writing them again", () => {
    expect(dayOfName("Tuesday, November 17th 2026", "dddd, MMMM Do YYYY")).toBe("2026-11-17");
    // The weekday must agree with the date.
    expect(dayOfName("Monday, November 17th 2026", "dddd, MMMM Do YYYY")).toBeUndefined();
    expect(dayOfName("17 Nov 26", "D MMM YY")).toBe("2026-11-17");
    expect(dayOfName("Day 2026.11.17", "[Day] YYYY.MM.DD")).toBe("2026-11-17");
    expect(dayOfName("2026-W47", "GGGG-[W]WW")).toBeUndefined();
    expect(dayOfName("17 Smarch 2026", "D MMMM YYYY")).toBeUndefined();
  });
});
