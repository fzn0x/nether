// The calendar plugin's CalDAV (ADR 0090): an account's calendars found
// from the address typed, by current-user-principal (RFC 5397), then
// calendar-home-set and each calendar in it (RFC 4791), by PROPFIND; its
// events read by a calendar-query for the window's time range, then kept
// in step by sync-collection (RFC 6578) with the last token where the
// server gives one, the events that changed read by calendar-multiget.
// The XML is read by @xmldom/xmldom, since the plugin's worker has no
// DOMParser. A server that keeps calendars at another origin than its
// address, as iCloud does, reaches it once the person allows it.
import { DOMParser, type Element, type Node, onErrorStopParsing } from "@xmldom/xmldom";
import {
  type Connection,
  type HttpResponse,
  type Json,
  type PluginContext,
  isJsonObject,
} from "@nether/plugin-api";
import { type CalendarEvent, readEvents } from "./events.ts";

/** What the plugin reaches to read its calendars. */
export type Reach = Pick<PluginContext, "connections" | "http" | "store">;

const dav = "DAV:";
const caldav = "urn:ietf:params:xml:ns:caldav";

/** The most hrefs one calendar-multiget asks for, keeping its body small. */
export const multigetLimit = 100;

export const caldavWords = {
  refused: "The server refused the user name or password.",
  answered: "The server answered {status}.",
  notXml: "The server's answer does not read as XML.",
  notAllowed: "Its calendars are at {host}, which was not allowed. Refresh to be asked again.",
  noCalendars: "The server has no calendars of events for this account.",
} as const;

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** Thrown with why an account's calendars could not be read. */
export class CalDavProblem extends Error {
  override readonly name = "CalDavProblem";
}

/** One resource of a multistatus answer. */
export interface DavResource {
  /** Its address, as the server wrote it, often a path alone. */
  readonly href: string;
  /** The response's own status, as a member removed since a sync's 404. */
  readonly status?: number;
  /** The properties found for it, by namespace and name, as `DAV: displayname`. */
  readonly props: ReadonlyMap<string, Element>;
}

export interface Multistatus {
  readonly resources: readonly DavResource[];
  /** A sync-collection's new token. */
  readonly syncToken?: string;
}

const named = (namespace: string, name: string) => `${namespace} ${name}`;

/** The elements among a parent's children named so. */
function childrenNamed(parent: Element, namespace: string, name: string): Element[] {
  const found: Element[] = [];
  for (let at = 0; at < parent.childNodes.length; at++) {
    const node: Node | null = parent.childNodes.item(at);
    if (node?.nodeType !== 1) continue;
    const element = node as Element;
    if (element.namespaceURI === namespace && element.localName === name) found.push(element);
  }
  return found;
}

function textOf(element: Element | undefined): string {
  return (element?.textContent ?? "").trim();
}

/** The code of a status line, as `HTTP/1.1 404 Not Found`. */
function statusOf(element: Element | undefined): number | undefined {
  const code = /^HTTP\/[\d.]+\s+(\d{3})/i.exec(textOf(element))?.[1];
  return code === undefined ? undefined : Number(code);
}

/** Reads a multistatus answer (RFC 4918): each response's href, status and properties found. */
export function readMultistatus(text: string): Multistatus {
  let root: Element | null;
  try {
    // An error stops it, and nothing is written to the console.
    root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
      text,
      "application/xml",
    ).documentElement;
  } catch {
    throw new CalDavProblem(caldavWords.notXml);
  }
  if (root?.namespaceURI !== dav || root.localName !== "multistatus") {
    throw new CalDavProblem(caldavWords.notXml);
  }
  const resources = childrenNamed(root, dav, "response").flatMap((response): DavResource[] => {
    const href = textOf(childrenNamed(response, dav, "href")[0]);
    if (href === "") return [];
    const props = new Map<string, Element>();
    for (const propstat of childrenNamed(response, dav, "propstat")) {
      const status = statusOf(childrenNamed(propstat, dav, "status")[0]) ?? 200;
      if (status < 200 || status > 299) continue;
      for (const prop of childrenNamed(propstat, dav, "prop")) {
        for (let at = 0; at < prop.childNodes.length; at++) {
          const node: Node | null = prop.childNodes.item(at);
          if (node?.nodeType !== 1) continue;
          const element = node as Element;
          props.set(named(element.namespaceURI ?? "", element.localName ?? ""), element);
        }
      }
    }
    const status = statusOf(childrenNamed(response, dav, "status")[0]);
    return [{ href, props, ...(status === undefined ? {} : { status }) }];
  });
  const token = textOf(childrenNamed(root, dav, "sync-token")[0]);
  return { resources, ...(token === "" ? {} : { syncToken: token }) };
}

/** The hrefs a property holds, as current-user-principal and calendar-home-set do. */
function hrefsIn(prop: Element | undefined): string[] {
  if (prop === undefined) return [];
  return childrenNamed(prop, dav, "href")
    .map((each) => textOf(each))
    .filter((href) => href !== "");
}

/** Text as XML's text, for hrefs and tokens in a request. */
function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const head = '<?xml version="1.0" encoding="utf-8"?>\n';
const spaces = `xmlns:d="DAV:" xmlns:c="${caldav}"`;

function propfind(props: string): string {
  return `${head}<d:propfind ${spaces}><d:prop>${props}</d:prop></d:propfind>`;
}

/** An instant as CalDAV's time ranges write it, in UTC: `20261117T080000Z`. */
export function utcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** A calendar-query for the events that overlap a time (RFC 4791, 7.8). */
export function queryBody(from: Date, to: Date): string {
  return (
    `${head}<c:calendar-query ${spaces}><d:prop><d:getetag/><c:calendar-data/></d:prop>` +
    '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">' +
    `<c:time-range start="${utcStamp(from)}" end="${utcStamp(to)}"/>` +
    "</c:comp-filter></c:comp-filter></c:filter></c:calendar-query>"
  );
}

/** A sync-collection since a token, asking each member's tag (RFC 6578, 3.2). */
export function syncBody(token: string): string {
  return (
    `${head}<d:sync-collection ${spaces}><d:sync-token>${escapeXml(token)}</d:sync-token>` +
    "<d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>"
  );
}

/** A calendar-multiget of some members (RFC 4791, 7.9). */
export function multigetBody(hrefs: readonly string[]): string {
  return (
    `${head}<c:calendar-multiget ${spaces}><d:prop><d:getetag/><c:calendar-data/></d:prop>` +
    `${hrefs.map((href) => `<d:href>${escapeXml(href)}</d:href>`).join("")}</c:calendar-multiget>`
  );
}

/**
 * Where discovery starts on an address (RFC 6764): a server's host alone
 * is asked at its `/.well-known/caldav` first, then at the address itself.
 */
export function startsOf(address: URL): URL[] {
  return address.pathname === "/" && address.search === ""
    ? [new URL("/.well-known/caldav", address), address]
    : [address];
}

/** A calendar of an account, as discovery finds it. */
export interface Collection {
  /** Its whole address. */
  readonly href: string;
  readonly name: string;
  /** Its sync-token when it was found, where the server gives one. */
  readonly token?: string;
}

/** What a refresh of one account knows: whom it reaches for, and which origins the person refused. */
export interface Session {
  readonly reach: Reach;
  readonly connection: Connection;
  /** Whether the person may be asked again about an origin they refused: on Refresh. */
  readonly mayAsk: boolean;
  readonly refused: Set<string>;
  /** The other origins it may reach, so each is asked of the app once a read. */
  readonly allowed: Set<string>;
}

/** A read of an account, asking again about what the person refused only when it may. */
export function newSession(
  reach: Reach,
  connection: Connection,
  options: { readonly mayAsk?: boolean; readonly refused?: Iterable<string> } = {},
): Session {
  return {
    reach,
    connection,
    mayAsk: options.mayAsk === true,
    refused: new Set(options.refused ?? []),
    allowed: new Set(),
  };
}

/**
 * Makes sure the account may reach an address: its own origin, or another
 * its server named, once the person allows it; refused, says why.
 */
async function reachable(session: Session, url: URL): Promise<void> {
  if (url.origin === new URL(session.connection.address).origin) return;
  if (session.allowed.has(url.origin)) return;
  const fail = () => new CalDavProblem(fill(caldavWords.notAllowed, { host: url.host }));
  if (!session.mayAsk && session.refused.has(url.origin)) throw fail();
  if (!(await session.reach.connections.allow(session.connection.id, url.origin))) {
    session.refused.add(url.origin);
    throw fail();
  }
  session.refused.delete(url.origin);
  session.allowed.add(url.origin);
}

async function send(
  session: Session,
  url: URL,
  method: "PROPFIND" | "REPORT",
  depth: "0" | "1",
  body: string,
): Promise<HttpResponse> {
  await reachable(session, url);
  return session.reach.http.fetch({
    connection: session.connection.id,
    url: url.href,
    method,
    headers: { depth, "content-type": "application/xml; charset=utf-8" },
    body,
  });
}

/** An answer's multistatus, or why there is none. */
function multistatusOf(answer: HttpResponse): Multistatus {
  if (answer.status === 401) throw new CalDavProblem(caldavWords.refused);
  if (answer.status !== 207) {
    throw new CalDavProblem(fill(caldavWords.answered, { status: String(answer.status) }));
  }
  return readMultistatus(answer.text ?? "");
}

/** The last part of a path, as a calendar's name where the server gives none. */
function lastPart(href: string): string {
  const parts = new URL(href).pathname.split("/").filter((part) => part !== "");
  const last = parts.at(-1) ?? href;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Whether a resource is a calendar that holds events. */
function holdsEvents(resource: DavResource): boolean {
  const type = resource.props.get(named(dav, "resourcetype"));
  if (type === undefined || childrenNamed(type, caldav, "calendar").length === 0) return false;
  const supported = resource.props.get(named(caldav, "supported-calendar-component-set"));
  if (supported === undefined) return true;
  return childrenNamed(supported, caldav, "comp").some(
    (comp) => (comp.getAttribute("name") ?? "").toUpperCase() === "VEVENT",
  );
}

/**
 * Finds an account's calendars from its address: its principal, its
 * calendars' home, and each calendar there. A Google Calendar connection's
 * address is its owner's principal at Google's CalDAV, as Google's guide
 * names it, `/caldav/v2/<calendar>/user`; where Google lists no calendars
 * there, its own calendar is the one at `/caldav/v2/<calendar>/events`.
 */
export async function discover(session: Session): Promise<Collection[]> {
  if (session.connection.service !== "google-calendar") return discoverAt(session);
  try {
    return await discoverAt(session);
  } catch (error) {
    // A token Google refused says so; anything else falls back to the owner's calendar.
    if (error instanceof CalDavProblem && error.message === caldavWords.refused) throw error;
    const href = session.connection.address.replace(/\/user$/, "/events");
    return [{ href, name: session.connection.account ?? lastPart(href) }];
  }
}

async function discoverAt(session: Session): Promise<Collection[]> {
  const address = new URL(session.connection.address);
  let principal: URL | undefined;
  let failed: HttpResponse | undefined;
  const starts = startsOf(address);
  for (const start of starts) {
    let answer: HttpResponse;
    try {
      answer = await send(session, start, "PROPFIND", "0", propfind("<d:current-user-principal/>"));
    } catch (error) {
      // A well-known address sent on where the account may not reach is passed by, for the address itself.
      if (start === starts.at(-1)) throw error;
      continue;
    }
    if (answer.status === 401) throw new CalDavProblem(caldavWords.refused);
    if (answer.status !== 207) {
      failed = answer;
      continue;
    }
    const [first] = readMultistatus(answer.text ?? "").resources;
    const href = hrefsIn(first?.props.get(named(dav, "current-user-principal")))[0];
    // A server that names no principal is asked at the address itself.
    principal = new URL(href ?? start.href, start);
    break;
  }
  if (principal === undefined) {
    throw new CalDavProblem(fill(caldavWords.answered, { status: String(failed?.status ?? 0) }));
  }
  const homes = multistatusOf(
    await send(session, principal, "PROPFIND", "0", propfind("<c:calendar-home-set/>")),
  );
  const homeHref = hrefsIn(homes.resources[0]?.props.get(named(caldav, "calendar-home-set")))[0];
  const home = new URL(homeHref ?? principal.href, principal);
  const listed = multistatusOf(
    await send(
      session,
      home,
      "PROPFIND",
      "1",
      propfind(
        "<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><d:sync-token/>",
      ),
    ),
  );
  const found = listed.resources.filter(holdsEvents).map((resource): Collection => {
    const href = new URL(resource.href, home).href;
    const name = textOf(resource.props.get(named(dav, "displayname")));
    const token = textOf(resource.props.get(named(dav, "sync-token")));
    return { href, name: name === "" ? lastPart(href) : name, ...(token === "" ? {} : { token }) };
  });
  if (found.length === 0) throw new CalDavProblem(caldavWords.noCalendars);
  return found;
}

/** A calendar's member as kept: its tag, and its events in the window. */
export interface KeptResource {
  readonly etag?: string;
  readonly events: readonly CalendarEvent[];
}

/** The members a REPORT gave with their data, read for the time from `from` to `to`; those with none there left out. */
function resourcesOf(
  status: Multistatus,
  base: string,
  from: Date,
  to: Date,
): Map<string, KeptResource> {
  const read = new Map<string, KeptResource>();
  for (const resource of status.resources) {
    const data = textOf(resource.props.get(named(caldav, "calendar-data")));
    if (data === "") continue;
    let events: CalendarEvent[];
    try {
      events = readEvents(data, from, to);
    } catch {
      // A member that does not read is left out, and the others shown.
      continue;
    }
    if (events.length === 0) continue;
    const etag = textOf(resource.props.get(named(dav, "getetag")));
    read.set(new URL(resource.href, base).href, { events, ...(etag === "" ? {} : { etag }) });
  }
  return read;
}

/** A calendar's events that overlap a time, by its members. */
export async function query(
  session: Session,
  calendar: string,
  from: Date,
  to: Date,
): Promise<Map<string, KeptResource>> {
  const answer = multistatusOf(
    await send(session, new URL(calendar), "REPORT", "1", queryBody(from, to)),
  );
  return resourcesOf(answer, calendar, from, to);
}

/** A calendar's sync-token now, where the server gives one. */
async function tokenOf(session: Session, calendar: string): Promise<string | undefined> {
  const answer = await send(
    session,
    new URL(calendar),
    "PROPFIND",
    "0",
    propfind("<d:sync-token/>"),
  );
  if (answer.status !== 207) return undefined;
  const token = textOf(
    readMultistatus(answer.text ?? "").resources[0]?.props.get(named(dav, "sync-token")),
  );
  return token === "" ? undefined : token;
}

/** What changed in a calendar since a token: its members changed and removed, and the new token. */
export interface Changes {
  readonly changed: ReadonlyMap<string, string | undefined>;
  readonly removed: readonly string[];
  readonly token: string;
}

/** What changed since a token; undefined when the server no longer takes it, and all must be read again. */
export async function changesSince(
  session: Session,
  calendar: string,
  token: string,
): Promise<Changes | undefined> {
  const answer = await send(session, new URL(calendar), "REPORT", "0", syncBody(token));
  if (answer.status === 401) throw new CalDavProblem(caldavWords.refused);
  // A token the server no longer takes is answered 403 or 409 (RFC 6578, 3.2), or 400 by some.
  if (answer.status !== 207) return undefined;
  const status = readMultistatus(answer.text ?? "");
  const changed = new Map<string, string | undefined>();
  const removed: string[] = [];
  for (const resource of status.resources) {
    const href = new URL(resource.href, calendar).href;
    if (href === calendar) continue;
    if (resource.status === 404) {
      removed.push(href);
      continue;
    }
    const etag = textOf(resource.props.get(named(dav, "getetag")));
    changed.set(href, etag === "" ? undefined : etag);
  }
  return { changed, removed, token: status.syncToken ?? token };
}

/** Some members' events, read for the time from `from` to `to`, a batch at a time. */
export async function multiget(
  session: Session,
  calendar: string,
  hrefs: readonly string[],
  from: Date,
  to: Date,
): Promise<Map<string, KeptResource>> {
  const read = new Map<string, KeptResource>();
  for (let at = 0; at < hrefs.length; at += multigetLimit) {
    const batch = hrefs.slice(at, at + multigetLimit).map((href) => new URL(href).pathname);
    const answer = multistatusOf(
      await send(session, new URL(calendar), "REPORT", "1", multigetBody(batch)),
    );
    for (const [href, resource] of resourcesOf(answer, calendar, from, to)) {
      read.set(href, resource);
    }
  }
  return read;
}

/** A calendar of an account as the store keeps it. */
export interface KeptCalendar {
  readonly href: string;
  readonly name: string;
  readonly token?: string;
  readonly resources: Readonly<Record<string, KeptResource>>;
}

/** An account as the store keeps it: when it was read, for which days, its calendars, and why it failed. */
export interface KeptAccount {
  readonly read: number;
  readonly from: number;
  readonly to: number;
  readonly calendars: readonly KeptCalendar[];
  readonly failed?: string;
  /** The origins the person would not let it reach, asked again on Refresh. */
  readonly refused?: readonly string[];
}

function isEvent(value: Json): value is CalendarEvent & Json {
  if (!isJsonObject(value)) return false;
  const { title, allDay, start, end, location } = value;
  return (
    typeof title === "string" &&
    typeof allDay === "boolean" &&
    typeof start === "string" &&
    typeof end === "string" &&
    (location === undefined || typeof location === "string")
  );
}

function readCalendar(value: Json): KeptCalendar[] {
  if (!isJsonObject(value)) return [];
  const { href, name, token, resources } = value;
  if (typeof href !== "string" || typeof name !== "string" || !isJsonObject(resources)) return [];
  const kept: Record<string, KeptResource> = {};
  for (const [member, resource] of Object.entries(resources)) {
    if (!isJsonObject(resource) || !Array.isArray(resource.events)) continue;
    const { etag, events } = resource;
    kept[member] = {
      events: events.filter(isEvent),
      ...(typeof etag === "string" ? { etag } : {}),
    };
  }
  return [{ href, name, resources: kept, ...(typeof token === "string" ? { token } : {}) }];
}

/** An account as the store gives it; none when what is there does not read. */
export function readAccount(value: Json | undefined): KeptAccount | undefined {
  if (value === undefined || !isJsonObject(value)) return undefined;
  const { read, from, to, calendars, failed, refused } = value;
  if (
    typeof read !== "number" ||
    typeof from !== "number" ||
    typeof to !== "number" ||
    !Array.isArray(calendars)
  ) {
    return undefined;
  }
  return {
    read,
    from,
    to,
    calendars: calendars.flatMap(readCalendar),
    ...(typeof failed === "string" ? { failed } : {}),
    ...(Array.isArray(refused)
      ? { refused: refused.filter((each): each is string => typeof each === "string") }
      : {}),
  };
}

export function accountJson(account: KeptAccount): Json {
  return {
    read: account.read,
    from: account.from,
    to: account.to,
    calendars: account.calendars.map((calendar) => ({
      href: calendar.href,
      name: calendar.name,
      ...(calendar.token === undefined ? {} : { token: calendar.token }),
      resources: Object.fromEntries(
        Object.entries(calendar.resources).map(([href, resource]) => [
          href,
          {
            events: resource.events.map((event) => ({ ...event })),
            ...(resource.etag === undefined ? {} : { etag: resource.etag }),
          },
        ]),
      ),
    })),
    ...(account.failed === undefined ? {} : { failed: account.failed }),
    ...(account.refused === undefined || account.refused.length === 0
      ? {}
      : { refused: [...account.refused] }),
  };
}

/** A calendar read whole for the window, its token the one found before, so nothing is missed. */
async function readWhole(
  session: Session,
  calendar: Collection,
  from: Date,
  to: Date,
): Promise<KeptCalendar> {
  const resources = await query(session, calendar.href, from, to);
  return {
    href: calendar.href,
    name: calendar.name,
    resources: Object.fromEntries(resources),
    ...(calendar.token === undefined ? {} : { token: calendar.token }),
  };
}

/** A calendar kept in step since its token, or read whole when it has none, or the server no longer takes it. */
async function inStep(
  session: Session,
  kept: KeptCalendar,
  found: Collection,
  from: Date,
  to: Date,
): Promise<KeptCalendar> {
  if (kept.token === undefined) return readWhole(session, found, from, to);
  const changes = await changesSince(session, kept.href, kept.token);
  if (changes === undefined) {
    // Read whole again, with a token of now to keep in step from.
    const token = await tokenOf(session, kept.href);
    return readWhole(session, { ...found, ...(token === undefined ? {} : { token }) }, from, to);
  }
  const resources = new Map(Object.entries(kept.resources));
  for (const href of changes.removed) resources.delete(href);
  const stale = [...changes.changed].flatMap(([href, etag]) =>
    etag !== undefined && resources.get(href)?.etag === etag ? [] : [href],
  );
  const read = await multiget(session, kept.href, stale, from, to);
  for (const href of stale) {
    const resource = read.get(href);
    // A member with no events in the window any longer is not kept.
    if (resource === undefined) resources.delete(href);
    else resources.set(href, resource);
  }
  return {
    href: kept.href,
    name: found.name,
    token: changes.token,
    resources: Object.fromEntries(resources),
  };
}

/**
 * Reads an account's calendars again: found anew when the window moved or
 * the person asked, each kept in step by its token where it has one, and
 * read whole where not.
 */
export async function readAccountAgain(
  reach: Reach,
  connection: Connection,
  kept: KeptAccount | undefined,
  options: {
    readonly from: Date;
    readonly to: Date;
    readonly now: number;
    readonly force: boolean;
  },
): Promise<KeptAccount> {
  const { from, to, now, force } = options;
  const session = newSession(reach, connection, {
    mayAsk: force,
    refused: kept?.refused ?? [],
  });
  const sameWindow =
    kept !== undefined &&
    kept.calendars.length > 0 &&
    kept.from <= from.getTime() &&
    kept.to >= to.getTime();
  try {
    const found: Collection[] =
      sameWindow && !force
        ? kept.calendars.map(({ href, name }) => ({ href, name }))
        : await discover(session);
    const calendars = await Promise.all(
      found.map((calendar) => {
        const before = sameWindow
          ? kept.calendars.find((each) => each.href === calendar.href)
          : undefined;
        return before === undefined
          ? readWhole(session, calendar, from, to)
          : inStep(session, before, calendar, from, to);
      }),
    );
    return {
      read: now,
      from: from.getTime(),
      to: to.getTime(),
      calendars,
      ...(session.refused.size === 0 ? {} : { refused: [...session.refused] }),
    };
  } catch (error) {
    const failed = error instanceof Error ? error.message : String(error);
    const refused = session.refused.size === 0 ? {} : { refused: [...session.refused] };
    return kept === undefined
      ? { read: 0, from: 0, to: 0, calendars: [], failed, ...refused }
      : {
          read: kept.read,
          from: kept.from,
          to: kept.to,
          calendars: kept.calendars,
          failed,
          ...refused,
        };
  }
}
