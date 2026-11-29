// The services connections reach, as far as these parts of ADR 0090 build
// them: ICS feeds and CalDAV. Each says how a connection to it is made from
// what the person types, and how the app checks one before keeping it.
import type { ConnectionSecret, KeptConnection } from "./connections.ts";
import { type Answer, RequestRefused, sendRequest } from "./requests.ts";

/** What the person types for an ICS feed. */
export interface FeedInput {
  readonly id: string;
  readonly name: string;
  /** The feed's address, read by `readAddress`. */
  readonly url: URL;
  /** For a feed behind Basic authentication; most need none, their address being their secret. */
  readonly user?: string;
  readonly password?: string;
}

/**
 * An ICS feed's connection: shown by its host alone, since a feed's
 * address, as Google Calendar's secret address, is often its secret, and
 * reaching that host's origin.
 */
export function feedConnection(input: FeedInput): {
  readonly connection: KeptConnection;
  readonly secret: ConnectionSecret;
} {
  const user = input.user?.trim() ?? "";
  return {
    connection: {
      id: input.id,
      service: "ics",
      name: input.name.trim() === "" ? input.url.host : input.name.trim(),
      account: user,
      address: input.url.host,
      web: "",
      origins: [input.url.origin],
    },
    secret: {
      address: input.url.href,
      ...(user === "" ? {} : { user, password: input.password ?? "" }),
    },
  };
}

/** What the person types for a CalDAV account. */
export interface AccountInput {
  readonly id: string;
  readonly name: string;
  /** The server's address, read by `readAddress`: its host alone, or where its calendars are. */
  readonly url: URL;
  readonly user: string;
  /** An app password, as most servers ask for one. */
  readonly password: string;
}

/**
 * A CalDAV account's connection: shown by its address, which is no
 * secret, acting as its user, and reaching that address's origin, and
 * those the person allows later, as iCloud's other hosts.
 */
export function caldavConnection(input: AccountInput): {
  readonly connection: KeptConnection;
  readonly secret: ConnectionSecret;
} {
  const user = input.user.trim();
  return {
    connection: {
      id: input.id,
      service: "caldav",
      name: input.name.trim() === "" ? input.url.host : input.name.trim(),
      account: user,
      address: input.url.href,
      web: "",
      origins: [input.url.origin],
    },
    secret: { user, password: input.password },
  };
}

/**
 * Why a connection did not check: an answer that is not a success, one
 * that is not a calendar, credentials the server refused, or a request
 * that failed.
 */
export type CheckProblem =
  | { readonly problem: "status"; readonly status: number }
  | { readonly problem: "notCalendar" }
  | { readonly problem: "unauthorized" }
  | { readonly problem: "unreachable"; readonly message: string };

/** Whether text is an iCalendar file, as a feed gives one. */
export function isCalendar(text: string): boolean {
  return /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text.slice(0, 1024));
}

/** What a CalDAV client asks first: who the credential is (RFC 5397). */
export const principalQuery =
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>';

/**
 * Where a CalDAV client starts on an address (RFC 6764): a server's host
 * alone is asked at its `/.well-known/caldav`, which sends the request on
 * to where its calendars are, then at the address itself; any other
 * address is where they are.
 */
export function caldavStarts(address: string): readonly string[] {
  const { pathname, search } = new URL(address);
  return pathname === "/" && search === "" ? ["/.well-known/caldav", ""] : [""];
}

/** Checks a connection before the app keeps it; undefined when it works. */
export async function checkConnection(
  connection: KeptConnection,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
  http: boolean,
): Promise<CheckProblem | undefined> {
  const send = (url: string, method: "GET" | "PROPFIND", body?: string): Promise<Answer> =>
    sendRequest({
      connection,
      secret,
      request: {
        connection: connection.id,
        url,
        method,
        headers:
          body === undefined
            ? {}
            : { depth: "0", "content-type": "application/xml; charset=utf-8" },
        ...(body === undefined ? {} : { body }),
        as: "text",
      },
      fetch,
      http,
    });
  try {
    if (connection.service === "caldav") {
      // A CalDAV server answers who the credential is with a multistatus, 207.
      let last: Answer | undefined;
      for (const start of caldavStarts(connection.address)) {
        const answer = await send(start, "PROPFIND", principalQuery);
        if (answer.status === 207) return undefined;
        if (answer.status === 401 || answer.status === 403) return { problem: "unauthorized" };
        last = answer;
      }
      return { problem: "status", status: last?.status ?? 0 };
    }
    const answer = await send("", "GET");
    if (answer.status === 401 || answer.status === 403) return { problem: "unauthorized" };
    if (answer.status < 200 || answer.status > 299) {
      return { problem: "status", status: answer.status };
    }
    return isCalendar(answer.text ?? "") ? undefined : { problem: "notCalendar" };
  } catch (error) {
    return {
      problem: "unreachable",
      message: error instanceof RequestRefused ? error.message : "The request failed.",
    };
  }
}
