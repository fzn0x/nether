// Connections kept on the server (ADR 0090): an ICS feed and a CalDAV
// account, each checked at its service before it is kept, its secret sealed
// with NETHER_SECRET_KEY and never given back; the relay sending a plugin's
// request with the secret, only to the connection's origins and to
// addresses NETHER_INTEGRATIONS_PRIVATE allows; another origin a CalDAV
// server names, once allowed; and NETHER_INTEGRATIONS=off, and a server
// with no key, keeping none.
import { type IncomingHttpHeaders, type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { relayFetch } from "../src/integrations.ts";
import type { Resolver } from "../src/outbound.ts";
import { type SetUp, type TestServer, bearer, setUp, startServer } from "./app.ts";

let running: TestServer | undefined;
const services: Server[] = [];

afterEach(async () => {
  await running?.close();
  running = undefined;
  for (const server of services.splice(0)) {
    await new Promise((resolve) => server.close(resolve));
  }
});

type Test = TestServer & SetUp;

const secretKey = Buffer.alloc(32, 5).toString("base64");

async function start(
  env: Record<string, string> = {},
  integrationsResolve?: Resolver,
): Promise<Test> {
  running = await startServer({
    env: { NETHER_SECRET_KEY: secretKey, NETHER_INTEGRATIONS_PRIVATE: "loopback", ...env },
    ...(integrationsResolve === undefined ? {} : { integrationsResolve }),
  });
  return { ...running, ...(await setUp(running)) };
}

const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

interface Heard {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** A service on the loopback address: a feed, a page that is no calendar, and a CalDAV server for ada. */
async function service() {
  const heard: Heard[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
    request.on("end", () => {
      const path = request.url ?? "";
      heard.push({ method: request.method ?? "", path, headers: request.headers, body });
      if (path === "/private-abc/basic.ics") {
        response.writeHead(200, { "content-type": "text/calendar", etag: '"1"' }).end(ics);
      } else if (path === "/page.html") {
        response.writeHead(200, { "content-type": "text/html" }).end("<html></html>");
      } else if (path.startsWith("/dav/")) {
        if (request.headers.authorization !== basic("ada", "app-pass")) {
          response.writeHead(401, { "www-authenticate": 'Basic realm="dav"' }).end();
        } else if (path === "/dav/away/") {
          response.writeHead(301, { location: "http://127.0.0.2:9/dav/" }).end();
        } else {
          response
            .writeHead(207, { "content-type": "application/xml", dav: "1, calendar-access" })
            .end(
              '<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/</d:href></d:response></d:multistatus>',
            );
        }
      } else {
        response.writeHead(404).end();
      }
    });
  });
  services.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return { origin, heard };
}

function add(test: Test, body: Record<string, unknown>, token = test.token) {
  return test.server.inject({
    method: "POST",
    url: "/api/integrations/connections",
    headers: bearer(token),
    payload: body,
  });
}

function relay(test: Test, id: string, body: Record<string, unknown>, token = test.token) {
  return test.server.inject({
    method: "POST",
    url: `/api/integrations/connections/${id}/fetch`,
    headers: bearer(token),
    payload: { url: "", method: "GET", headers: {}, as: "text", ...body },
  });
}

interface Shown {
  readonly id: string;
  readonly service: string;
  readonly name: string;
  readonly account: string;
  readonly address: string;
  readonly origins: readonly string[];
}

/** A second account in the server, signed in. */
async function another(test: Test): Promise<string> {
  const invited = await test.server.inject({
    method: "POST",
    url: `/api/workspaces/${test.workspaceId}/invitations`,
    headers: bearer(test.token),
    payload: { role: "member" },
  });
  const joined = await test.server.inject({
    method: "POST",
    url: "/api/invitations/accept",
    payload: {
      token: invited.json<{ token: string }>().token,
      name: "Bo",
      email: "bo@example.org",
      password: "Bo's long password",
    },
  });
  return joined.json<{ token: string }>().token;
}

describe("connections kept on the server", () => {
  it("keep an ICS feed shown by its host, checked at the feed, its address sealed and never given back", async () => {
    const test = await start();
    const feed = await service();
    const made = await add(test, {
      service: "ics",
      name: " Work ",
      address: `${feed.origin}/private-abc/basic.ics`,
    });
    expect(made.statusCode).toBe(201);
    const kept = made.json<Shown>();
    const host = new URL(feed.origin).host;
    expect(kept).toMatchObject({
      service: "ics",
      name: "Work",
      account: "",
      address: host,
      origins: [feed.origin],
    });
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json()).toEqual({
      on: true,
      keepsConnections: true,
      http: true,
      connections: [{ ...kept, web: "" }],
      apps: [],
    });
    expect(listed.body).not.toContain("private-abc");
    // Checked once, as it was added, with no credential: its address is its secret.
    expect(
      feed.heard.map(({ method, path, headers }) => [method, path, headers.authorization]),
    ).toEqual([["GET", "/private-abc/basic.ics", undefined]]);
    const { rows } = await test.db.query("SELECT secret_box FROM integration_connections");
    expect(Buffer.from(rows[0]?.secret_box as Uint8Array).toString("latin1")).not.toContain(
      "private-abc",
    );

    // The relay reads the feed for the account's plugin, with what a plugin may send.
    const answer = await relay(test, kept.id, { headers: { "if-none-match": '"0"' } });
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({
      status: 200,
      headers: { "content-type": "text/calendar", etag: '"1"' },
      text: ics,
    });
    expect(feed.heard[1]?.headers["if-none-match"]).toBe('"0"');
  });

  it("refuse what is no calendar, a wrong password, and an address that is no address", async () => {
    const test = await start();
    const feed = await service();
    const page = await add(test, { service: "ics", address: `${feed.origin}/page.html` });
    expect(page.statusCode).toBe(422);
    expect(page.json()).toMatchObject({
      message: "That address gives no calendar in iCal format.",
      problem: { problem: "notCalendar" },
    });
    const wrong = await add(test, {
      service: "caldav",
      address: `${feed.origin}/dav/`,
      user: "ada",
      password: "not it",
    });
    expect(wrong.json()).toMatchObject({ problem: { problem: "unauthorized" } });
    expect(
      (await add(test, { service: "ics", address: "ftp://example.org/a.ics" })).json(),
    ).toMatchObject({ statusCode: 400 });
    expect(
      (await add(test, { service: "caldav", address: `${feed.origin}/dav/` })).json(),
    ).toMatchObject({ message: "A CalDAV account needs a user name and an app password." });
    const { rows } = await test.db.query("SELECT count(*) AS count FROM integration_connections");
    expect(Number(rows[0]?.count)).toBe(0);
  });

  it("reach no address that is not public unless NETHER_INTEGRATIONS_PRIVATE allows it", async () => {
    // A host whose name resolves to the admin's network.
    const resolve: Resolver = () => Promise.resolve([{ address: "10.1.2.3", family: 4 }]);
    const test = await start({ NETHER_INTEGRATIONS_PRIVATE: "off" }, resolve);
    const feed = await service();
    // http:// is for an address the admin allows, so it is refused as it is typed.
    expect(
      (await add(test, { service: "ics", address: `${feed.origin}/a.ics` })).json(),
    ).toMatchObject({ statusCode: 400 });
    expect(
      (await add(test, { service: "ics", address: "https://127.0.0.1/a.ics" })).json(),
    ).toMatchObject({
      message: "This address is not a public one, and NETHER_INTEGRATIONS_PRIVATE allows no other.",
    });
    const named = await add(test, { service: "ics", address: "https://calendar.internal/a.ics" });
    expect(named.statusCode).toBe(422);
    expect(named.json<{ message: string }>().message).toContain(
      "calendar.internal resolves to 10.1.2.3, which is not a public address: the server's admin can allow it with NETHER_INTEGRATIONS_PRIVATE.",
    );
    expect(feed.heard).toEqual([]);
  });

  it("keep a CalDAV account, relay its requests with Basic, and refuse what a plugin may not send", async () => {
    const test = await start();
    const dav = await service();
    const made = await add(test, {
      service: "caldav",
      name: "Home",
      address: `${dav.origin}/dav/`,
      user: "ada",
      password: "app-pass",
    });
    expect(made.statusCode).toBe(201);
    const account = made.json<Shown>();
    expect(account).toMatchObject({ account: "ada", address: `${dav.origin}/dav/` });
    const body =
      '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>';
    const answer = await relay(test, account.id, {
      method: "PROPFIND",
      headers: { depth: "0", "content-type": "application/xml" },
      body,
    });
    expect(answer.json()).toMatchObject({ status: 207, headers: { dav: "1, calendar-access" } });
    expect(dav.heard.at(-1)).toMatchObject({
      method: "PROPFIND",
      path: "/dav/",
      headers: { authorization: basic("ada", "app-pass"), depth: "0" },
      body,
    });
    // The app's own headers, another origin, a redirect elsewhere, an odd request.
    expect(
      (await relay(test, account.id, { headers: { Authorization: "Bearer x" } })).json(),
    ).toMatchObject({ statusCode: 400, message: "Only the app sets the header Authorization." });
    expect(
      (await relay(test, account.id, { url: "http://127.0.0.2:9/dav/" })).json(),
    ).toMatchObject({
      statusCode: 502,
      message: "The connection does not reach http://127.0.0.2:9.",
    });
    expect((await relay(test, account.id, { url: "away/" })).json()).toMatchObject({
      statusCode: 502,
      message: `${dav.origin} sent the request on to http://127.0.0.2:9, which the connection does not reach.`,
    });
    expect((await relay(test, account.id, { method: "TRACE" })).json()).toMatchObject({
      statusCode: 400,
    });
    // No one else's.
    const bo = await another(test);
    expect((await relay(test, account.id, {}, bo)).statusCode).toBe(404);
    expect((await add(test, { service: "ics", address: "x" }, bo)).statusCode).toBe(400);
  });

  it("let a CalDAV account reach another origin its server named, and no other kind", async () => {
    const test = await start();
    const dav = await service();
    const feed = await service();
    const account = (
      await add(test, {
        service: "caldav",
        address: `${dav.origin}/dav/`,
        user: "ada",
        password: "app-pass",
      })
    ).json<Shown>();
    const allow = (id: string, origin: string) =>
      test.server.inject({
        method: "POST",
        url: `/api/integrations/connections/${id}/origins`,
        headers: bearer(test.token),
        payload: { origin },
      });
    const allowed = await allow(account.id, feed.origin);
    expect(allowed.json<Shown>().origins).toEqual([dav.origin, feed.origin]);
    expect((await allow(account.id, feed.origin)).json<Shown>().origins).toHaveLength(2);
    // Now it reaches the other origin, with its credential.
    await relay(test, account.id, { url: `${feed.origin}/private-abc/basic.ics` });
    expect(feed.heard.at(-1)?.headers.authorization).toBe(basic("ada", "app-pass"));
    expect((await allow(account.id, `${feed.origin}/path`)).statusCode).toBe(400);
    const icsFeed = (
      await add(test, { service: "ics", address: `${feed.origin}/private-abc/basic.ics` })
    ).json<Shown>();
    expect((await allow(icsFeed.id, dav.origin)).json()).toMatchObject({
      message: "Only a CalDAV connection may reach another origin.",
    });
  });

  it("rename and remove, while off too, and keep nothing with no key or when turned off", async () => {
    const test = await start();
    const feed = await service();
    const kept = (
      await add(test, { service: "ics", address: `${feed.origin}/private-abc/basic.ics` })
    ).json<Shown>();
    const renamed = await test.server.inject({
      method: "PATCH",
      url: `/api/integrations/connections/${kept.id}`,
      headers: bearer(test.token),
      payload: { name: "Office" },
    });
    expect(renamed.json<Shown>().name).toBe("Office");

    // Off, on another node of the same database: nothing added or relayed,
    // and what was kept listed, to be removed.
    const off = await startServer({
      env: { NETHER_SECRET_KEY: secretKey, NETHER_INTEGRATIONS: "off" },
      nodeOf: test,
    });
    const asOff = { ...test, server: off.server };
    const listed = await off.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json()).toMatchObject({ on: false, keepsConnections: false });
    expect(listed.json<{ connections: Shown[] }>().connections.map((each) => each.name)).toEqual([
      "Office",
    ]);
    expect((await relay(asOff, kept.id, {})).statusCode).toBe(403);
    expect((await add(asOff, { service: "ics", address: `${feed.origin}/x.ics` })).statusCode).toBe(
      403,
    );
    const removed = await off.server.inject({
      method: "DELETE",
      url: `/api/integrations/connections/${kept.id}`,
      headers: bearer(test.token),
    });
    expect(removed.statusCode).toBe(204);
    await off.close();

    // With no key, the server keeps none.
    const keyless = await startServer({ env: {}, nodeOf: test });
    try {
      const asKeyless = { ...test, server: keyless.server };
      expect(
        (await add(asKeyless, { service: "ics", address: "https://calendar.example.org/a.ics" }))
          .statusCode,
      ).toBe(409);
      const listed = await keyless.server.inject({
        method: "GET",
        url: "/api/integrations",
        headers: bearer(test.token),
      });
      expect(listed.json()).toMatchObject({ on: true, keepsConnections: false, http: false });
    } finally {
      await keyless.close();
    }
  });

  it("open no secret sealed with another key", async () => {
    const test = await start();
    const feed = await service();
    const kept = (
      await add(test, { service: "ics", address: `${feed.origin}/private-abc/basic.ics` })
    ).json<Shown>();
    const other = await startServer({
      env: {
        NETHER_SECRET_KEY: Buffer.alloc(32, 6).toString("base64"),
        NETHER_INTEGRATIONS_PRIVATE: "loopback",
      },
      nodeOf: test,
    });
    try {
      const answer = await relay({ ...test, server: other.server }, kept.id, {});
      expect(answer.statusCode).toBe(409);
      expect(answer.json<{ message: string }>().message).toContain("NETHER_SECRET_KEY");
    } finally {
      await other.close();
    }
  });

  it("are the account's own, by a session", async () => {
    const test = await start();
    const anonymous = await test.server.inject({ method: "GET", url: "/api/integrations" });
    expect(anonymous.statusCode).toBe(401);
  });
});

describe("relayFetch", () => {
  it("refuses a public address over http://, naming its origin alone", async () => {
    const fetch = relayFetch(true, () =>
      Promise.resolve([{ address: "93.184.215.14", family: 4 }]),
    );
    await expect(fetch("http://calendar.example.org/private-abc/a.ics")).rejects.toThrow(
      "http://calendar.example.org is a public address, which the relay reaches over https:// alone.",
    );
  });
});
