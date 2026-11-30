// The calendar plugin's CalDAV (ADR 0090) on answers shaped as servers
// that are not in CI write them, by their documentation: iCloud, whose
// calendars are at another host than its address; Fastmail, whose
// well-known address sends a request on to where it may not go; Nextcloud,
// whose calendars' home holds an inbox, an outbox and lists of tasks; and
// tokens a server no longer takes, answered 403 as RFC 6578 has it; and
// Google Calendar, whose principal and events Google's CalDAV guide names
// under `/caldav/v2/<calendar>/`. Each says the behaviour it assumes. Radicale's own answers are read in
// integration/caldav.test.ts.
import type { Connection, HttpRequest, HttpResponse, Json } from "@nether/plugin-api";
import { describe, expect, it } from "vitest";
import {
  CalDavProblem,
  type KeptAccount,
  accountJson,
  caldavWords,
  discover,
  multigetBody,
  multigetLimit,
  newSession,
  queryBody,
  readAccount,
  readAccountAgain,
  readMultistatus,
  startsOf,
  syncBody,
  utcStamp,
} from "../src/plugins/calendar/caldav.ts";
import { dayBounds, windowAround } from "../src/plugins/calendar/events.ts";
import {
  type Reach,
  accountCalendars,
  calendars,
  covering,
  keptCalendars,
  refreshAccount,
} from "../src/plugins/calendar/feeds.ts";
import { chosen, statusLines } from "../src/plugins/calendar/view.ts";

const crlf = (lines: readonly string[]) => `${lines.join("\r\n")}\r\n`;

/** An event of an hour at a floating time, on 17 November 2026, the day these tests stand on, unless it says. */
function event(uid: string, title: string, at = "090000", day = "20261117"): string {
  const end = `${String(Number(at.slice(0, 2)) + 1).padStart(2, "0")}${at.slice(2)}`;
  return crlf([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTART:${day}T${at}`,
    `DTEND:${day}T${end}`,
    `SUMMARY:${title}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]);
}

const now = new Date(2026, 10, 17, 8).getTime();

/** A multistatus of responses, each its href and the XML of its found properties. */
function multistatus(
  responses: readonly { href: string; props?: string; status?: string }[],
  token?: string,
): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:" ' +
    'xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/">' +
    responses
      .map(
        ({ href, props, status }) =>
          `<d:response><d:href>${href}</d:href>` +
          (status === undefined
            ? `<d:propstat><d:prop>${props ?? ""}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`
            : `<d:status>${status}</d:status>`) +
          "</d:response>",
      )
      .join("") +
    (token === undefined ? "" : `<d:sync-token>${token}</d:sync-token>`) +
    "</d:multistatus>"
  );
}

const calendarType = (components = ["VEVENT"]) =>
  "<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>" +
  `<c:supported-calendar-component-set>${components.map((name) => `<c:comp name="${name}"/>`).join("")}</c:supported-calendar-component-set>`;

const data = (text: string) =>
  `<c:calendar-data>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</c:calendar-data>`;

type Route = (request: HttpRequest) => HttpResponse | undefined;

const ok = (text: string): HttpResponse => ({ status: 207, headers: {}, text });

/** What the plugin reaches: a server answering by its routes, and the person answering whether origins may be reached. */
function fakeReach(connection: Connection, routes: Route[], allowing: boolean[] = []) {
  const kept = new Map<string, Json>();
  const sent: HttpRequest[] = [];
  const asked: string[] = [];
  const reach: Reach = {
    connections: {
      list: () => Promise.resolve([connection]),
      add: () => Promise.resolve(),
      onChange: () => Promise.resolve({ dispose: () => Promise.resolve() }),
      allow(id, origin) {
        asked.push(`${id} ${origin}`);
        return Promise.resolve(allowing.shift() ?? false);
      },
    },
    http: {
      fetch(request) {
        sent.push(request);
        for (const route of routes) {
          const answer = route(request);
          if (answer !== undefined) return Promise.resolve(answer);
        }
        return Promise.resolve({ status: 404, headers: {}, text: "" });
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
  return { reach, sent, asked, kept };
}

/** A route for a method at an address, its body holding some text. */
function at(method: string, url: string, answer: () => HttpResponse, holding = ""): Route {
  return (request) =>
    request.method === method && request.url === url && (request.body ?? "").includes(holding)
      ? answer()
      : undefined;
}

function account(address: string, name = "Home"): Connection {
  return { id: "a1", service: "caldav", name, account: "ada", address, where: "device" };
}

describe("reading CalDAV's XML", () => {
  it("reads responses with any prefix, leaving out what was not found", () => {
    const read = readMultistatus(
      '<multistatus xmlns="DAV:"><response><href>/ada/</href><propstat><prop>' +
        "<displayname>Ada</displayname></prop><status>HTTP/1.1 200 OK</status></propstat>" +
        "<propstat><prop><getetag/></prop><status>HTTP/1.1 404 Not Found</status></propstat>" +
        "</response><response><href>/ada/gone.ics</href><status>HTTP/1.1 404 Not Found</status></response>" +
        "<response><href></href></response><sync-token>t2</sync-token></multistatus>",
    );
    expect(read.syncToken).toBe("t2");
    expect(read.resources.map((each) => [each.href, each.status, [...each.props.keys()]])).toEqual([
      ["/ada/", undefined, ["DAV: displayname"]],
      ["/ada/gone.ics", 404, []],
    ]);
    const prefixed = readMultistatus(
      '<A:multistatus xmlns:A="DAV:"><A:response><A:href>/x/</A:href></A:response></A:multistatus>',
    );
    expect(prefixed.resources.map((each) => each.href)).toEqual(["/x/"]);
  });

  it("refuses what is not XML, and XML that is no multistatus", () => {
    expect(() => readMultistatus("<html><body>Sign in")).toThrow(caldavWords.notXml);
    expect(() => readMultistatus('<d:error xmlns:d="DAV:"/>')).toThrow(CalDavProblem);
  });

  it("writes its requests' times in UTC, and its hrefs and tokens as XML's text", () => {
    expect(utcStamp(new Date(Date.UTC(2026, 10, 17, 8, 30)))).toBe("20261117T083000Z");
    const { from, to } = windowAround(new Date(now));
    expect(queryBody(from, to)).toContain(
      `<c:time-range start="${utcStamp(from)}" end="${utcStamp(to)}"/>`,
    );
    expect(syncBody("t<1>&")).toContain("<d:sync-token>t&lt;1&gt;&amp;</d:sync-token>");
    expect(multigetBody(["/a&b.ics"])).toContain("<d:href>/a&amp;b.ics</d:href>");
  });

  it("starts at a host's well-known address, else where the address says", () => {
    expect(startsOf(new URL("https://caldav.icloud.com/")).map((each) => each.href)).toEqual([
      "https://caldav.icloud.com/.well-known/caldav",
      "https://caldav.icloud.com/",
    ]);
    expect(
      startsOf(new URL("https://cloud.example.org/remote.php/dav")).map((each) => each.href),
    ).toEqual(["https://cloud.example.org/remote.php/dav"]);
  });
});

/**
 * iCloud, as its CalDAV answers are documented by those who reach it:
 * caldav.icloud.com names the principal, whose calendars' home is at a
 * pNN-caldav.icloud.com host, on port 443 written out.
 */
function icloud() {
  const base = "https://caldav.icloud.com";
  const other = "https://p42-caldav.icloud.com";
  const routes: Route[] = [
    at("PROPFIND", `${base}/.well-known/caldav`, () =>
      ok(
        multistatus([
          {
            href: "/",
            props:
              "<d:current-user-principal><d:href>/12345/principal/</d:href></d:current-user-principal>",
          },
        ]),
      ),
    ),
    at("PROPFIND", `${base}/12345/principal/`, () =>
      ok(
        multistatus([
          {
            href: "/12345/principal/",
            props: `<c:calendar-home-set><d:href>${other}:443/12345/calendars/</d:href></c:calendar-home-set>`,
          },
        ]),
      ),
    ),
    at("PROPFIND", `${other}/12345/calendars/`, () =>
      ok(
        multistatus([
          { href: "/12345/calendars/", props: "<d:resourcetype><d:collection/></d:resourcetype>" },
          {
            href: "/12345/calendars/home/",
            props: `${calendarType()}<d:displayname>Home</d:displayname><d:sync-token>t1</d:sync-token>`,
          },
          {
            href: "/12345/calendars/tasks/",
            props: `${calendarType(["VTODO"])}<d:displayname>Reminders</d:displayname>`,
          },
        ]),
      ),
    ),
    at(
      "REPORT",
      `${other}/12345/calendars/home/`,
      () =>
        ok(
          multistatus([
            {
              href: "/12345/calendars/home/a.ics",
              props: `<d:getetag>"1"</d:getetag>${data(event("a", "Dentist"))}`,
            },
          ]),
        ),
      "calendar-query",
    ),
  ];
  return { base, other, routes };
}

describe("an account's calendars", () => {
  it("are found at another host once the person allows it, the tasks left out", async () => {
    const { base, other, routes } = icloud();
    const fake = fakeReach(account(`${base}/`), routes, [true]);
    const read = await refreshAccount(fake.reach, account(`${base}/`), now);
    expect(read.failed).toBeUndefined();
    expect(fake.asked).toEqual([`a1 ${other}`]);
    expect(read.calendars.map(({ href, name, token }) => [href, name, token])).toEqual([
      [`${other}/12345/calendars/home/`, "Home", "t1"],
    ]);
    const shown = accountCalendars(account(`${base}/`), read);
    expect(
      shown.map((each) => [
        each.connection.name,
        each.account,
        each.feed?.events.map((one) => one.title),
      ]),
    ).toEqual([["Home", "Home", ["Dentist"]]]);
  });

  it("say so when the person does not allow the other host, and ask again only on Refresh", async () => {
    const { base, other, routes } = icloud();
    const connection = account(`${base}/`);
    const fake = fakeReach(connection, routes, [false]);
    const refused = await refreshAccount(fake.reach, connection, now);
    expect(refused.failed).toBe(
      "Its calendars are at p42-caldav.icloud.com, which was not allowed. Refresh to be asked again.",
    );
    expect(refused.refused).toEqual([other]);
    // Read again when stale, it does not ask; on Refresh it does.
    const again = await refreshAccount(fake.reach, connection, now + 60 * 60_000);
    expect(again.failed).toBe(refused.failed);
    expect(fake.asked).toHaveLength(1);
    const allowed = fakeReach(connection, routes, [true]);
    for (const [key, value] of fake.kept) allowed.kept.set(key, value);
    const forced = await refreshAccount(allowed.reach, connection, now + 2 * 60 * 60_000, true);
    expect(forced.failed).toBeUndefined();
    expect(forced.refused).toBeUndefined();
    expect(allowed.asked).toEqual([`a1 ${other}`]);
  });

  it("pass a well-known address sent on elsewhere, for the address itself (as Fastmail's may be)", async () => {
    const base = "https://caldav.fastmail.com";
    const connection = account(`${base}/`);
    const routes: Route[] = [
      (request) => {
        if (request.url === `${base}/.well-known/caldav`) {
          throw new Error(
            `${base} sent the request on to https://www.fastmail.com, which the connection does not reach.`,
          );
        }
        return undefined;
      },
      at("PROPFIND", `${base}/`, () =>
        ok(
          multistatus([
            {
              href: "/",
              props:
                "<d:current-user-principal><d:href>/dav/principals/user/ada@fastmail.com/</d:href></d:current-user-principal>",
            },
          ]),
        ),
      ),
      at("PROPFIND", `${base}/dav/principals/user/ada@fastmail.com/`, () =>
        ok(
          multistatus([
            {
              href: "/dav/principals/user/ada@fastmail.com/",
              props:
                "<c:calendar-home-set><d:href>/dav/calendars/user/ada@fastmail.com/</d:href></c:calendar-home-set>",
            },
          ]),
        ),
      ),
      at("PROPFIND", `${base}/dav/calendars/user/ada@fastmail.com/`, () =>
        ok(
          multistatus([
            {
              href: "/dav/calendars/user/ada@fastmail.com/Default/",
              props: `${calendarType()}<d:displayname>Personal</d:displayname>`,
            },
          ]),
        ),
      ),
    ];
    expect(await discover(newSession(fakeReach(connection, routes).reach, connection))).toEqual([
      { href: `${base}/dav/calendars/user/ada@fastmail.com/Default/`, name: "Personal" },
    ]);
  });

  it("leave out a home's inbox, outbox and lists of tasks, and name one by its path (as Nextcloud's)", async () => {
    const base = "https://cloud.example.org";
    const connection = account(`${base}/remote.php/dav`);
    const principal = "/remote.php/dav/principals/users/ada/";
    const home = "/remote.php/dav/calendars/ada/";
    const routes: Route[] = [
      at("PROPFIND", `${base}/remote.php/dav`, () =>
        ok(
          multistatus([
            {
              href: "/remote.php/dav/",
              props: `<d:current-user-principal><d:href>${principal}</d:href></d:current-user-principal>`,
            },
          ]),
        ),
      ),
      at("PROPFIND", `${base}${principal}`, () =>
        ok(
          multistatus([
            {
              href: principal,
              props: `<c:calendar-home-set><d:href>${home}</d:href></c:calendar-home-set>`,
            },
          ]),
        ),
      ),
    ];
    const listing = ok(
      multistatus([
        {
          href: `${home}inbox/`,
          props: "<d:resourcetype><d:collection/><c:schedule-inbox/></d:resourcetype>",
        },
        {
          href: `${home}outbox/`,
          props: "<d:resourcetype><d:collection/><c:schedule-outbox/></d:resourcetype>",
        },
        {
          href: `${home}personal/`,
          props: `${calendarType(["VEVENT", "VTODO"])}<d:displayname>Personal</d:displayname>`,
        },
        {
          href: `${home}todo/`,
          props: `${calendarType(["VTODO"])}<d:displayname>Tasks</d:displayname>`,
        },
        {
          href: `${home}contact_birthdays/`,
          props: "<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>",
        },
      ]),
    );
    const fake = fakeReach(connection, [
      at("PROPFIND", `${base}${home}`, () => listing),
      ...routes,
    ]);
    expect((await discover(newSession(fake.reach, connection))).map((each) => each.name)).toEqual([
      "Personal",
      "contact_birthdays",
    ]);
  });

  it("are looked for where the address is, when the server names no principal nor home", async () => {
    const connection = account("https://dav.example.org/cal/");
    const fake = fakeReach(connection, [
      at(
        "PROPFIND",
        "https://dav.example.org/cal/",
        () => ok(multistatus([{ href: "/cal/work/", props: calendarType() }])),
        "sync-token",
      ),
      at("PROPFIND", "https://dav.example.org/cal/", () => ok(multistatus([{ href: "/cal/" }]))),
    ]);
    expect(await discover(newSession(fake.reach, connection))).toEqual([
      { href: "https://dav.example.org/cal/work/", name: "work" },
    ]);
  });

  it("say why they could not be found: a refused password, an odd answer, or none of events", async () => {
    const connection = account("https://dav.example.org/dav/");
    const find = (routes: Route[]) =>
      discover(newSession(fakeReach(connection, routes).reach, connection));
    await expect(find([() => ({ status: 401, headers: {}, text: "" })])).rejects.toThrow(
      caldavWords.refused,
    );
    await expect(find([() => ({ status: 405, headers: {}, text: "" })])).rejects.toThrow(
      "The server answered 405.",
    );
    await expect(
      find([
        (request) =>
          request.body?.includes("current-user-principal") === true
            ? ok(multistatus([{ href: "/dav/" }]))
            : { status: 500, headers: {}, text: "" },
      ]),
    ).rejects.toThrow("The server answered 500.");
    await expect(find([() => ok(multistatus([{ href: "/dav/" }]))])).rejects.toThrow(
      caldavWords.noCalendars,
    );
  });
});

/** A server with one calendar that keeps sync tokens, its members as given, answering what changed as asked. */
function syncing(members: Map<string, string>, changes: () => HttpResponse) {
  const base = "https://dav.example.org";
  const calendar = `${base}/ada/work/`;
  const routes: Route[] = [
    at("PROPFIND", `${base}/dav/`, () =>
      ok(
        multistatus([
          {
            href: "/dav/",
            props: "<d:current-user-principal><d:href>/ada/</d:href></d:current-user-principal>",
          },
        ]),
      ),
    ),
    at(
      "PROPFIND",
      `${base}/ada/`,
      () =>
        ok(
          multistatus([
            {
              href: "/ada/",
              props: "<c:calendar-home-set><d:href>/ada/</d:href></c:calendar-home-set>",
            },
          ]),
        ),
      "calendar-home-set",
    ),
    at("PROPFIND", `${base}/ada/`, () =>
      ok(
        multistatus([
          {
            href: "/ada/work/",
            props: `${calendarType()}<d:displayname>Work</d:displayname><d:sync-token>t1</d:sync-token>`,
          },
        ]),
      ),
    ),
    at(
      "PROPFIND",
      calendar,
      () => ok(multistatus([{ href: "/ada/work/", props: "<d:sync-token>t9</d:sync-token>" }])),
      "sync-token",
    ),
    at(
      "REPORT",
      calendar,
      () =>
        ok(
          multistatus(
            [...members].map(([href, text]) => ({
              href,
              props: `<d:getetag>"${href}"</d:getetag>${data(text)}`,
            })),
          ),
        ),
      "calendar-query",
    ),
    at("REPORT", calendar, changes, "sync-collection"),
    (request) =>
      request.method === "REPORT" && request.body?.includes("calendar-multiget") === true
        ? ok(
            multistatus(
              [...request.body.matchAll(/<d:href>([^<]+)<\/d:href>/g)].flatMap(([, href]) => {
                const text = href === undefined ? undefined : members.get(href);
                return href === undefined || text === undefined
                  ? []
                  : [{ href, props: `<d:getetag>"${href}2"</d:getetag>${data(text)}` }];
              }),
            ),
          )
        : undefined,
  ];
  return { connection: account(`${base}/dav/`, "Office"), calendar, routes };
}

/** A Google Calendar connection, at its owner's principal under Google's CalDAV. */
function googleCalendar(): Connection {
  return {
    id: "g1",
    service: "google-calendar",
    name: "Google Calendar (ada@example.org)",
    account: "ada@example.org",
    address: "https://apidata.googleusercontent.com/caldav/v2/ada@example.org/user",
    where: "device",
  };
}

describe("Google Calendar's calendars", () => {
  const base = "https://apidata.googleusercontent.com/caldav/v2";
  const principal = `${base}/ada@example.org/user`;
  const events = `${base}/ada@example.org/events`;
  const report = at(
    "REPORT",
    events,
    () =>
      ok(
        multistatus([
          {
            href: "/caldav/v2/ada%40example.org/events/a.ics",
            props: `<d:getetag>"1"</d:getetag>${data(event("a", "Standup"))}`,
          },
        ]),
      ),
    "calendar-query",
  );

  // Assumed: the principal names itself and a home that lists each calendar, as RFC 4791 asks.
  it("are found from the principal, as any CalDAV server's, at Google's host alone", async () => {
    const routes: Route[] = [
      at("PROPFIND", principal, () =>
        ok(
          multistatus([
            {
              href: "/caldav/v2/ada%40example.org/user",
              props:
                "<d:current-user-principal><d:href>/caldav/v2/ada%40example.org/user</d:href></d:current-user-principal>" +
                "<c:calendar-home-set><d:href>/caldav/v2/</d:href></c:calendar-home-set>",
            },
          ]),
        ),
      ),
      at("PROPFIND", `${base}/ada%40example.org/user`, () =>
        ok(
          multistatus([
            {
              href: "/caldav/v2/ada%40example.org/user",
              props: "<c:calendar-home-set><d:href>/caldav/v2/</d:href></c:calendar-home-set>",
            },
          ]),
        ),
      ),
      at("PROPFIND", `${base}/`, () =>
        ok(
          multistatus([
            {
              href: "/caldav/v2/ada%40example.org/events/",
              props: `${calendarType()}<d:displayname>Ada</d:displayname><d:sync-token>s1</d:sync-token>`,
            },
          ]),
        ),
      ),
    ];
    const fake = fakeReach(googleCalendar(), routes);
    const found = await discover(newSession(fake.reach, googleCalendar()));
    expect(found).toEqual([
      { href: `${base}/ada%40example.org/events/`, name: "Ada", token: "s1" },
    ]);
    expect(fake.asked).toEqual([]);
  });

  // Assumed: where Google lists no calendars at the home, the owner's own is at /events.
  it("fall back to the owner's calendar, and read it as any CalDAV calendar", async () => {
    const routes: Route[] = [
      at("PROPFIND", principal, () => ({ status: 404, headers: {}, text: "" })),
      report,
    ];
    const fake = fakeReach(googleCalendar(), routes);
    const read = await refreshAccount(fake.reach, googleCalendar(), now);
    expect(read.failed).toBeUndefined();
    expect(read.calendars.map(({ href, name }) => [href, name])).toEqual([
      [events, "ada@example.org"],
    ]);
    const shown = await calendars(fake.reach, { minutes: 15, now });
    expect(shown.flatMap((each) => each.feed?.events.map((one) => one.title) ?? [])).toEqual([
      "Standup",
    ]);
  });

  it("say when Google refuses the token, and fall back from nothing else", async () => {
    const fake = fakeReach(googleCalendar(), [
      at("PROPFIND", principal, () => ({ status: 401, headers: {}, text: "" })),
    ]);
    await expect(discover(newSession(fake.reach, googleCalendar()))).rejects.toThrow(
      caldavWords.refused,
    );
  });
});

describe("keeping an account in step", () => {
  it("reads only what changed since the token, and forgets what was removed", async () => {
    const members = new Map([
      ["/ada/work/a.ics", event("a", "Standup")],
      ["/ada/work/b.ics", event("b", "Review", "140000")],
      ["/ada/work/c.ics", event("c", "Lunch", "120000")],
    ]);
    let changes: HttpResponse = ok("");
    const server = syncing(members, () => changes);
    const fake = fakeReach(server.connection, server.routes);
    const first = await refreshAccount(fake.reach, server.connection, now);
    expect(first.calendars[0]?.token).toBe("t1");
    members.set("/ada/work/a.ics", event("a", "Standup moved", "100000"));
    members.set("/ada/work/d.ics", event("d", "Retro", "160000"));
    changes = ok(
      multistatus(
        [
          { href: "/ada/work/", props: '<d:getetag>"x"</d:getetag>' },
          { href: "/ada/work/a.ics", props: '<d:getetag>"changed"</d:getetag>' },
          // Its tag is the one kept, so it is not read again.
          { href: "/ada/work/c.ics", props: '<d:getetag>"/ada/work/c.ics"</d:getetag>' },
          { href: "/ada/work/d.ics", props: "" },
          { href: "/ada/work/b.ics", status: "HTTP/1.1 404 Not Found" },
        ],
        "t2",
      ),
    );
    fake.sent.length = 0;
    const second = await refreshAccount(fake.reach, server.connection, now + 60_000);
    expect(
      fake.sent.map((each) => /sync-collection|calendar-multiget/.exec(each.body ?? "")?.[0]),
    ).toEqual(["sync-collection", "calendar-multiget"]);
    expect(fake.sent[1]?.body).toContain(
      "<d:href>/ada/work/a.ics</d:href><d:href>/ada/work/d.ics</d:href>",
    );
    expect(second.calendars[0]?.token).toBe("t2");
    const titles = accountCalendars(server.connection, second)[0]
      ?.feed?.events.map((each) => each.title)
      .sort();
    expect(titles).toEqual(["Lunch", "Retro", "Standup moved"]);
  });

  it("reads whole again with a new token when the server no longer takes the old one", async () => {
    const members = new Map([["/ada/work/a.ics", event("a", "Standup")]]);
    const server = syncing(members, () => ({
      status: 403,
      headers: {},
      text: '<d:error xmlns:d="DAV:"><d:valid-sync-token/></d:error>',
    }));
    const fake = fakeReach(server.connection, server.routes);
    await refreshAccount(fake.reach, server.connection, now);
    fake.sent.length = 0;
    const again = await refreshAccount(fake.reach, server.connection, now + 60_000);
    expect(
      fake.sent.map((each) => [
        each.method,
        /sync-collection|sync-token|calendar-query/.exec(each.body ?? "")?.[0],
      ]),
    ).toEqual([
      ["REPORT", "sync-collection"],
      ["PROPFIND", "sync-token"],
      ["REPORT", "calendar-query"],
    ]);
    expect(again.calendars[0]?.token).toBe("t9");
  });

  it("asks for changed members a batch at a time", async () => {
    const members = new Map<string, string>();
    const server = syncing(members, () =>
      ok(
        multistatus(
          Array.from({ length: multigetLimit + 5 }, (_, n) => ({
            href: `/ada/work/${String(n)}.ics`,
            props: "",
          })),
          "t2",
        ),
      ),
    );
    const fake = fakeReach(server.connection, server.routes);
    await refreshAccount(fake.reach, server.connection, now);
    for (let n = 0; n < multigetLimit + 5; n++)
      members.set(`/ada/work/${String(n)}.ics`, event(String(n), `Event ${String(n)}`));
    fake.sent.length = 0;
    const read = await refreshAccount(fake.reach, server.connection, now + 60_000);
    expect(
      fake.sent.filter((each) => each.body?.includes("calendar-multiget") === true),
    ).toHaveLength(2);
    expect(Object.keys(read.calendars[0]?.resources ?? {})).toHaveLength(multigetLimit + 5);
  });

  it("keeps what it had, and says why, when a read fails; and a member that does not read is left out", async () => {
    const members = new Map([
      ["/ada/work/a.ics", event("a", "Standup")],
      ["/ada/work/odd.ics", "not a calendar"],
    ]);
    const server = syncing(members, () => ({ status: 401, headers: {}, text: "" }));
    const fake = fakeReach(server.connection, server.routes);
    const first = await refreshAccount(fake.reach, server.connection, now);
    expect(Object.keys(first.calendars[0]?.resources ?? {})).toEqual([
      "https://dav.example.org/ada/work/a.ics",
    ]);
    const failed = await refreshAccount(fake.reach, server.connection, now + 60_000);
    expect(failed.failed).toBe(caldavWords.refused);
    expect(failed.read).toBe(now);
    expect(failed.calendars).toEqual(first.calendars);
  });
});

describe("what an account's calendars show", () => {
  const kept: KeptAccount = {
    read: now,
    from: 0,
    to: 0,
    calendars: [
      { href: "https://dav.example.org/ada/work/", name: "Work", token: "t1", resources: {} },
      { href: "https://dav.example.org/ada/home/", name: "Family", resources: {} },
    ],
    failed: "The server answered 503.",
    refused: ["https://p1.example.org"],
  };

  it("are kept and read back as they were, and what does not read is dropped", () => {
    expect(readAccount(accountJson(kept))).toEqual(kept);
    expect(readAccount("odd")).toBeUndefined();
    expect(readAccount({ read: 1, from: 0, to: 0, calendars: ["odd", { href: "h" }] })).toEqual({
      read: 1,
      from: 0,
      to: 0,
      calendars: [],
    });
  });

  it("go by their own names or their account's, and say an account's failure once", () => {
    const connection = account("https://dav.example.org/dav/", "Office");
    const shown = accountCalendars(connection, kept);
    expect(shown.map((each) => each.connection.name)).toEqual(["Work", "Family"]);
    const office = chosen(shown, ["office"]);
    expect("calendars" in office ? office.calendars.length : 0).toBe(2);
    const family = chosen(shown, ["family"]);
    expect("calendars" in family ? family.calendars.map((each) => each.collection) : []).toEqual([
      "https://dav.example.org/ada/home/",
    ]);
    expect(statusLines(shown)[0]).toBe("Office could not be read: The server answered 503.");
    expect(statusLines(shown)).toHaveLength(2);
    expect(accountCalendars(connection, undefined)).toEqual([{ connection, feed: undefined }]);
    expect(accountCalendars(connection, { ...kept, calendars: [] })[0]?.connection.name).toBe(
      "Office",
    );
  });

  it("show what was kept at once, and read a day outside the window of its server", async () => {
    const members = new Map([
      ["/ada/work/a.ics", event("a", "Standup")],
      // Past the days kept, so read only when shown.
      ["/ada/work/later.ics", event("later", "Later", "090000", "20280110")],
    ]);
    const server = syncing(members, () => ok(""));
    const fake = fakeReach(server.connection, server.routes);
    expect(await keptCalendars(fake.reach)).toEqual([
      { connection: server.connection, feed: undefined },
    ]);
    const shown = await calendars(fake.reach, { minutes: 15, now });
    expect(shown.map((each) => each.connection.name)).toEqual(["Work"]);
    expect((await keptCalendars(fake.reach)).map((each) => each.connection.name)).toEqual(["Work"]);
    fake.sent.length = 0;
    const far = await covering(fake.reach, shown, "2028-01-10", 1);
    expect(fake.sent.map((each) => [each.method, each.url])).toEqual([["REPORT", server.calendar]]);
    expect(fake.sent[0]?.body).toContain(`start="${utcStamp(dayBounds("2028-01-10").start)}"`);
    expect(far[0]?.feed?.events.map((each) => each.title)).toEqual(["Later"]);
    expect(shown[0]?.feed?.events.map((each) => each.title)).toEqual(["Standup"]);
  });

  it("start again whole when the window moved", async () => {
    const members = new Map([["/ada/work/a.ics", event("a", "Standup")]]);
    const server = syncing(members, () => ok(""));
    const fake = fakeReach(server.connection, server.routes);
    const before = readAccount(
      accountJson(await refreshAccount(fake.reach, server.connection, now)),
    );
    fake.sent.length = 0;
    const { from, to } = windowAround(new Date(now + 2 * 24 * 60 * 60_000));
    await readAccountAgain(fake.reach, server.connection, before, { from, to, now, force: false });
    expect(fake.sent[0]?.body).toContain("current-user-principal");
  });
});
