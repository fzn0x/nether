// The calendars the calendar plugin reads (ADR 0090): each of the person's
// ICS feeds, and each calendar of their CalDAV accounts, kept in the
// plugin's store on this device with when it was read, and read again when
// what shows it finds it older than the plugin's period. A feed is asked
// with If-None-Match and If-Modified-Since, so one that has not changed
// sends nothing again; an account sends only what changed, where its
// server keeps sync tokens. A day outside the days kept is read when it is
// shown.
import { type Connection, type Json, isJsonObject } from "@nether/plugin-api";
import {
  type KeptAccount,
  type Reach,
  accountJson,
  newSession,
  query,
  readAccount,
  readAccountAgain,
} from "./caldav.ts";
import { type CalendarEvent, addDays, dayBounds, readEvents, windowAround } from "./events.ts";

export type { Reach } from "./caldav.ts";

/** A feed as the store keeps it. */
export interface KeptFeed {
  /** When it was last read, in milliseconds. */
  readonly read: number;
  /** The days it was read for. */
  readonly from: number;
  readonly to: number;
  readonly etag?: string;
  readonly modified?: string;
  readonly events: readonly CalendarEvent[];
  /** Why its last refresh failed, if it did. */
  readonly failed?: string;
}

/**
 * A calendar as the plugin shows it: its connection, named as the calendar
 * is, and what was kept of it, with why it could not be read.
 */
export interface Calendar {
  readonly connection: Connection;
  readonly feed: KeptFeed | undefined;
  /** For a calendar of a CalDAV account: the account's name, and the calendar's address on its server. */
  readonly account?: string;
  readonly collection?: string;
}

/** Whether a connection is an account of calendars read by CalDAV: a server's, or Google Calendar's. */
const isAccount = (connection: Connection) =>
  connection.service === "caldav" || connection.service === "google-calendar";

const keyOf = (connection: Connection) =>
  isAccount(connection) ? `caldav:${connection.id}` : `feed:${connection.id}`;

/** Whether the calendar reads a connection: an ICS feed or a CalDAV account. */
const isSource = (connection: Connection) => connection.service === "ics" || isAccount(connection);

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

/** A feed as the store gives it; none when what is there does not read. */
export function readKept(value: Json | undefined): KeptFeed | undefined {
  if (value === undefined || !isJsonObject(value)) return undefined;
  const { read, from, to, etag, modified, events, failed } = value;
  if (
    typeof read !== "number" ||
    typeof from !== "number" ||
    typeof to !== "number" ||
    !Array.isArray(events)
  ) {
    return undefined;
  }
  return {
    read,
    from,
    to,
    events: events.filter(isEvent),
    ...(typeof etag === "string" ? { etag } : {}),
    ...(typeof modified === "string" ? { modified } : {}),
    ...(typeof failed === "string" ? { failed } : {}),
  };
}

function keptJson(feed: KeptFeed): Json {
  return {
    read: feed.read,
    from: feed.from,
    to: feed.to,
    events: feed.events.map((event) => ({ ...event })),
    ...(feed.etag === undefined ? {} : { etag: feed.etag }),
    ...(feed.modified === undefined ? {} : { modified: feed.modified }),
    ...(feed.failed === undefined ? {} : { failed: feed.failed }),
  };
}

/** What a feed or an account kept says: how old it is, against a period in minutes, at `now`. */
export function isStale(
  feed: Pick<KeptFeed, "read" | "from" | "to"> | undefined,
  minutes: number,
  now: number,
): boolean {
  if (feed === undefined) return true;
  const { from, to } = windowAround(new Date(now));
  return (
    now - feed.read >= minutes * 60_000 || feed.from > from.getTime() || feed.to < to.getTime()
  );
}

/** Reads a feed again, and keeps what it gives, or why it failed beside what was kept. */
export async function refresh(
  reach: Reach,
  connection: Connection,
  now: number,
): Promise<KeptFeed> {
  const kept = readKept(await reach.store.get(keyOf(connection)));
  const { from, to } = windowAround(new Date(now));
  const sameWindow = kept !== undefined && kept.from <= from.getTime() && kept.to >= to.getTime();
  let next: KeptFeed;
  try {
    const answer = await reach.http.fetch({
      connection: connection.id,
      headers: {
        // Asked as it was last read, unless the window moved and it must be read whole.
        ...(sameWindow && kept.etag !== undefined ? { "if-none-match": kept.etag } : {}),
        ...(sameWindow && kept.modified !== undefined
          ? { "if-modified-since": kept.modified }
          : {}),
      },
    });
    if (answer.status === 304 && kept !== undefined) {
      next = withoutFailure({ ...kept, read: now });
    } else if (answer.status < 200 || answer.status > 299) {
      throw new Error(`The feed answered ${String(answer.status)}.`);
    } else {
      const etag = answer.headers.etag;
      const modified = answer.headers["last-modified"];
      next = {
        read: now,
        from: from.getTime(),
        to: to.getTime(),
        events: readEvents(answer.text ?? "", from, to),
        ...(etag === undefined ? {} : { etag }),
        ...(modified === undefined ? {} : { modified }),
      };
    }
  } catch (error) {
    const failed = error instanceof Error ? error.message : String(error);
    next =
      kept === undefined
        ? { read: 0, from: 0, to: 0, events: [], failed }
        : { ...withoutFailure(kept), failed };
  }
  await reach.store.set(keyOf(connection), keptJson(next));
  return next;
}

function withoutFailure(feed: KeptFeed): KeptFeed {
  return {
    read: feed.read,
    from: feed.from,
    to: feed.to,
    events: feed.events,
    ...(feed.etag === undefined ? {} : { etag: feed.etag }),
    ...(feed.modified === undefined ? {} : { modified: feed.modified }),
  };
}

/** Reads an account's calendars again, and keeps what they give, or why they failed beside what was kept. */
export async function refreshAccount(
  reach: Reach,
  connection: Connection,
  now: number,
  force = false,
): Promise<KeptAccount> {
  const kept = readAccount(await reach.store.get(keyOf(connection)));
  const { from, to } = windowAround(new Date(now));
  const next = await readAccountAgain(reach, connection, kept, { from, to, now, force });
  await reach.store.set(keyOf(connection), accountJson(next));
  return next;
}

/**
 * An account's calendars as the plugin shows them, each named as its
 * server names it; the account alone while none was read, with why.
 */
export function accountCalendars(
  connection: Connection,
  account: KeptAccount | undefined,
): Calendar[] {
  if (account === undefined) return [{ connection, feed: undefined }];
  const { read, from, to, failed } = account;
  const state = { read, from, to, ...(failed === undefined ? {} : { failed }) };
  if (account.calendars.length === 0) return [{ connection, feed: { ...state, events: [] } }];
  return account.calendars.map((calendar) => ({
    connection: { ...connection, name: calendar.name },
    feed: {
      ...state,
      events: Object.values(calendar.resources).flatMap((resource) => resource.events),
    },
    account: connection.name,
    collection: calendar.href,
  }));
}

/** The calendars of the person's feeds and accounts, as the store keeps them, read again where stale or asked. */
export async function calendars(
  reach: Reach,
  options: { readonly minutes: number; readonly now: number; readonly force?: boolean },
): Promise<Calendar[]> {
  const force = options.force === true;
  const connections = (await reach.connections.list()).filter(isSource);
  const each = await Promise.all(
    connections.map(async (connection): Promise<Calendar[]> => {
      if (isAccount(connection)) {
        const kept = readAccount(await reach.store.get(keyOf(connection)));
        const account =
          force || isStale(kept, options.minutes, options.now)
            ? await refreshAccount(reach, connection, options.now, force)
            : kept;
        return accountCalendars(connection, account);
      }
      const kept = readKept(await reach.store.get(keyOf(connection)));
      const feed =
        force || isStale(kept, options.minutes, options.now)
          ? await refresh(reach, connection, options.now)
          : kept;
      return [{ connection, feed }];
    }),
  );
  return each.flat();
}

/**
 * The calendars for days that may lie outside the window kept: a calendar
 * whose kept days do not hold them is read for those days alone, and what
 * it gives is shown, not kept.
 */
export async function covering(
  reach: Reach,
  all: readonly Calendar[],
  first: string,
  days: number,
): Promise<Calendar[]> {
  const from = dayBounds(first).start;
  const to = dayBounds(addDays(first, days)).start;
  return Promise.all(
    all.map(async (calendar) => {
      const { feed } = calendar;
      if (feed === undefined || (feed.from <= from.getTime() && feed.to >= to.getTime())) {
        return calendar;
      }
      try {
        let events: CalendarEvent[];
        if (calendar.collection === undefined) {
          const answer = await reach.http.fetch({ connection: calendar.connection.id });
          if (answer.status < 200 || answer.status > 299) {
            throw new Error(`The feed answered ${String(answer.status)}.`);
          }
          events = readEvents(answer.text ?? "", from, to);
        } else {
          // Only those days, asked of the server that keeps them.
          const read = await query(
            newSession(reach, calendar.connection),
            calendar.collection,
            from,
            to,
          );
          events = [...read.values()].flatMap((resource) => resource.events);
        }
        return { ...calendar, feed: { ...withoutFailure(feed), events } };
      } catch (error) {
        const failed = error instanceof Error ? error.message : String(error);
        return { ...calendar, feed: { ...withoutFailure(feed), events: [], failed } };
      }
    }),
  );
}

/** The calendars as kept, read again nowhere: what shows at once, before a refresh. */
export async function keptCalendars(reach: Reach): Promise<Calendar[]> {
  const connections = (await reach.connections.list()).filter(isSource);
  const each = await Promise.all(
    connections.map(async (connection): Promise<Calendar[]> => {
      const value = await reach.store.get(keyOf(connection));
      return isAccount(connection)
        ? accountCalendars(connection, readAccount(value))
        : [{ connection, feed: readKept(value) }];
    }),
  );
  return each.flat();
}
