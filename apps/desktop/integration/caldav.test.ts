// The calendar plugin's CalDAV against a real server (ADR 0090): Radicale,
// pinned in test/radicale/requirements.txt, with htpasswd users, seeded by
// MKCALENDAR and PUT. An account's calendars found from the server's
// well-known address, a wrong password refused, events read by time range,
// and kept in step by sync-collection and its token as events change,
// are removed and are added between two reads.
//
// They run when NETHER_TEST_RADICALE names the server, as CI sets it
// (test/radicale/start.sh), and are skipped otherwise.
import {
  type KeptConnection,
  caldavConnection,
  checkConnection,
  readPluginRequest,
  sendRequest,
  shownConnection,
} from "@nether/integrations";
import type { Json } from "@nether/plugin-api";
import { beforeEach, describe, expect, it } from "vitest";
import { readAccount } from "../src/plugins/calendar/caldav.ts";
import { addDays, localDay } from "../src/plugins/calendar/events.ts";
import { type Reach, calendars, refreshAccount } from "../src/plugins/calendar/feeds.ts";

const server = process.env.NETHER_TEST_RADICALE ?? "";
const user = "ada";
const password = "ada-password";

/** Basic authentication for the test's own requests, which seed the server. */
const basic = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

async function dav(
  method: string,
  path: string,
  body?: string,
  headers: Record<string, string> = {},
) {
  const answer = await fetch(new URL(path, server), {
    method,
    headers: { authorization: basic, ...headers },
    ...(body === undefined ? {} : { body }),
  });
  return { status: answer.status, text: await answer.text() };
}

/** Removes every calendar the user has, so each test starts with its own. */
async function emptyHome() {
  const listed = await dav("PROPFIND", `/${user}/`, undefined, { depth: "1" });
  for (const [, href] of listed.text.matchAll(/<href>([^<]+)<\/href>/g)) {
    if (href !== undefined && href !== `/${user}/`) await dav("DELETE", href);
  }
}

/** Makes a calendar of events, or of tasks alone. */
async function makeCalendar(path: string, name: string, component = "VEVENT") {
  const made = await dav(
    "MKCALENDAR",
    path,
    `<?xml version="1.0" encoding="utf-8"?>
<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop>
<d:displayname>${name}</d:displayname>
<c:supported-calendar-component-set><c:comp name="${component}"/></c:supported-calendar-component-set>
</d:prop></d:set></c:mkcalendar>`,
    { "content-type": "application/xml; charset=utf-8" },
  );
  expect(made.status).toBe(201);
}

const stamp = (day: string, time: string) => `${day.replace(/-/g, "")}T${time}`;

/** An event on a day of the device's calendar, at a floating time. */
function event(uid: string, title: string, day: string, from = "090000", to = "093000"): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nether//Tests//EN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    "DTSTAMP:20261101T000000Z",
    `DTSTART:${stamp(day, from)}`,
    `DTEND:${stamp(day, to)}`,
    `SUMMARY:${title}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

async function put(path: string, text: string) {
  const answer = await dav("PUT", path, text, { "content-type": "text/calendar; charset=utf-8" });
  expect([201, 204]).toContain(answer.status);
}

/** The account as the Connections tab makes it, from the server's host alone. */
function account(secret = password) {
  return caldavConnection({ id: "a1", name: "Home", url: new URL(server), user, password: secret });
}

/** What the plugin reaches, with the app's own rules for requests, and each request it sends. */
function reachOf(connection: KeptConnection, secret: { user?: string; password?: string }) {
  const kept = new Map<string, Json>();
  const sent: { method: string; url: string; body: string }[] = [];
  const reach: Reach = {
    connections: {
      list: () => Promise.resolve([shownConnection(connection, "device")]),
      add: () => Promise.resolve(),
      onChange: () => Promise.resolve({ dispose: () => Promise.resolve() }),
      allow: () => Promise.resolve(false),
    },
    http: {
      async fetch(request) {
        const checked = readPluginRequest({
          connection: request.connection,
          url: request.url ?? "",
          method: request.method ?? "GET",
          headers: { ...request.headers },
          ...(request.body === undefined ? {} : { body: request.body }),
          as: "text",
        });
        sent.push({ method: checked.method, url: checked.url, body: checked.body ?? "" });
        const answer = await sendRequest({
          connection,
          secret,
          request: checked,
          fetch,
          http: true,
        });
        return {
          status: answer.status,
          headers: answer.headers,
          ...(answer.text === undefined ? {} : { text: answer.text }),
        };
      },
    },
    store: {
      get: (key) => Promise.resolve(kept.get(key)),
      set(key, value) {
        kept.set(key, value);
        return Promise.resolve();
      },
      delete(key) {
        kept.delete(key);
        return Promise.resolve();
      },
      keys: () => Promise.resolve([...kept.keys()]),
    },
  };
  return { reach, sent, kept };
}

describe.skipIf(server === "")("CalDAV against Radicale", () => {
  const today = localDay(new Date());
  const work = `/${user}/work/`;

  beforeEach(async () => {
    await emptyHome();
    await makeCalendar(work, "Work");
    await makeCalendar(`/${user}/tasks/`, "Tasks", "VTODO");
    await put(`${work}standup.ics`, event("standup@nether.test", "Standup", today));
    await put(
      `${work}review.ics`,
      event("review@nether.test", "Review", addDays(today, 1), "140000", "150000"),
    );
    // Two years ahead, past the days the calendar keeps.
    await put(`${work}later.ics`, event("later@nether.test", "Later", addDays(today, 730)));
  });

  it("checks an account from the server's host, and refuses a wrong password", async () => {
    const good = account();
    expect(await checkConnection(good.connection, good.secret, fetch, true)).toBeUndefined();
    const bad = account("not-the-password");
    expect(await checkConnection(bad.connection, bad.secret, fetch, true)).toEqual({
      problem: "unauthorized",
    });
    const refused = reachOf(bad.connection, bad.secret);
    const read = await refreshAccount(
      refused.reach,
      shownConnection(bad.connection, "device"),
      Date.now(),
    );
    expect(read.failed).toBe("The server refused the user name or password.");
  });

  it("finds the calendars of events from the well-known address, and reads them by time range", async () => {
    const { connection, secret } = account();
    const { reach, sent } = reachOf(connection, secret);
    const shown = await calendars(reach, { minutes: 15, now: Date.now() });
    // The tasks list holds no events, so it is left out.
    expect(shown.map((each) => [each.connection.name, each.account])).toEqual([["Work", "Home"]]);
    expect(shown[0]?.feed?.events.map((each) => each.title).sort()).toEqual(["Review", "Standup"]);
    expect(sent.map((each) => [each.method, new URL(each.url).pathname])).toEqual([
      ["PROPFIND", "/.well-known/caldav"],
      ["PROPFIND", `/${user}/`],
      ["PROPFIND", `/${user}/`],
      ["REPORT", work],
    ]);
    expect(sent[3]?.body).toContain("<c:time-range");
  });

  it("keeps in step by sync-collection, reading only what changed since its token", async () => {
    const { connection, secret } = account();
    const { reach, sent, kept } = reachOf(connection, secret);
    const shownAs = shownConnection(connection, "device");
    const first = await refreshAccount(reach, shownAs, Date.now());
    expect(first.calendars[0]?.token).toMatch(/\S/);
    // Between two reads: one event changed, one removed, one added.
    await put(
      `${work}standup.ics`,
      event("standup@nether.test", "Standup at ten", today, "100000", "103000"),
    );
    await dav("DELETE", `${work}review.ics`);
    await put(`${work}lunch.ics`, event("lunch@nether.test", "Lunch", today, "120000", "130000"));
    sent.length = 0;
    const second = await refreshAccount(reach, shownAs, Date.now() + 60_000);
    expect(second.failed).toBeUndefined();
    expect(sent.map((each) => [each.method, each.body.includes("sync-collection")])).toEqual([
      ["REPORT", true],
      ["REPORT", false],
    ]);
    expect(sent[1]?.body).toContain("calendar-multiget");
    expect(sent[1]?.body).not.toContain("later.ics");
    const events = Object.values(second.calendars[0]?.resources ?? {})
      .flatMap((resource) => resource.events)
      .map((each) => each.title)
      .sort();
    expect(events).toEqual(["Lunch", "Standup at ten"]);
    expect(second.calendars[0]?.token).not.toBe(first.calendars[0]?.token);
    // What the store keeps reads back as it was.
    expect(readAccount(kept.get("caldav:a1"))?.calendars[0]?.token).toBe(
      second.calendars[0]?.token,
    );
  });

  it("reads the calendar whole again when the server no longer takes its token", async () => {
    const { connection, secret } = account();
    const { reach, sent, kept } = reachOf(connection, secret);
    const shownAs = shownConnection(connection, "device");
    await refreshAccount(reach, shownAs, Date.now());
    const stored = readAccount(kept.get("caldav:a1"));
    if (stored === undefined) throw new Error("Nothing was kept.");
    kept.set("caldav:a1", {
      ...(kept.get("caldav:a1") as Record<string, Json>),
      calendars: [
        {
          href: stored.calendars[0]?.href ?? "",
          name: "Work",
          token: "http://radicale.org/ns/sync/not-a-token",
          resources: {},
        },
      ],
    });
    sent.length = 0;
    const again = await refreshAccount(reach, shownAs, Date.now() + 60_000);
    expect(again.failed).toBeUndefined();
    expect(sent.map((each) => each.method)).toEqual(["REPORT", "PROPFIND", "REPORT"]);
    expect(
      Object.values(again.calendars[0]?.resources ?? {}).flatMap((each) =>
        each.events.map((one) => one.title),
      ),
    ).toHaveLength(2);
    expect(again.calendars[0]?.token).toMatch(/^http/);
  });
});
