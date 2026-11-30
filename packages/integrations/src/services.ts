// The services connections reach, as far as these parts of ADR 0090 build
// them: ICS feeds, CalDAV, GitHub, Google and Slack. Each says how a connection to it is
// made from what the person types, and how the app checks one before
// keeping it, and learns whom it acts as.
import type { ConnectionSecret, KeptConnection } from "./connections.ts";
import { driveUserOf } from "./google.ts";
import { readWho, refusedErrors } from "./slack.ts";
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

/** GitHub's own API, for a connection to github.com. */
export const githubApi = "https://api.github.com/";

/** The headers GitHub's REST API asks for, which plugins and the server send alike. */
export const githubHeaders: Readonly<Record<string, string>> = {
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
  "user-agent": "Nether",
};

/**
 * Where a GitHub connection reaches: github.com's API, or an Enterprise
 * Server's under `/api/v3/`; and the web host its links are at.
 */
export function githubPlace(server: URL | undefined): {
  readonly api: string;
  readonly web: string;
} {
  if (server === undefined) return { api: githubApi, web: "github.com" };
  return { api: new URL("/api/v3/", server.origin).href, web: server.host };
}

/** What the person gives for GitHub on a device with no server: a token, and an Enterprise Server's address if they use one. */
export interface TokenInput {
  readonly id: string;
  readonly name: string;
  /** A personal access token, fine-grained with Issues, Pull requests and Metadata read only. */
  readonly token: string;
  /** A GitHub Enterprise Server's address, as `https://github.example.org`; none for github.com. */
  readonly server?: URL;
  /** Who the token acts as, once the check has said. */
  readonly account?: string;
}

/**
 * A GitHub connection: shown by its account once known, reaching the API's
 * origin, its links at the web host, and its token kept as its secret.
 */
export function githubConnection(input: TokenInput): {
  readonly connection: KeptConnection;
  readonly secret: ConnectionSecret;
} {
  const { api, web } = githubPlace(input.server);
  const account = input.account ?? "";
  const named = input.name.trim();
  return {
    connection: {
      id: input.id,
      service: "github",
      name: named !== "" ? named : account !== "" ? `GitHub (${account})` : web,
      account,
      address: api,
      web,
      origins: [new URL(api).origin],
    },
    secret: { token: input.token.trim() },
  };
}

/** Who a GitHub connection acts as, as its `GET /user` answers: its login. */
export function loginOf(text: string | undefined): string | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    const login =
      typeof value === "object" && value !== null
        ? (value as { login?: unknown }).login
        : undefined;
    return typeof login === "string" && login !== "" ? login : undefined;
  } catch {
    return undefined;
  }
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

/**
 * What a check found: why the connection does not work, or whom it acts as
 * when the service says, and its web host where the account says which,
 * as a Slack workspace's.
 */
export type Checked =
  | { readonly problem: CheckProblem; readonly account?: undefined; readonly web?: undefined }
  | { readonly problem?: undefined; readonly account?: string; readonly web?: string };

/** Checks a connection before the app keeps it; undefined when it works. */
export async function checkConnection(
  connection: KeptConnection,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
  http: boolean,
): Promise<CheckProblem | undefined> {
  return (await identify(connection, secret, fetch, http)).problem;
}

/** Checks a connection, and learns whom it acts as where the service says, as GitHub's login. */
export async function identify(
  connection: KeptConnection,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
  http: boolean,
): Promise<Checked> {
  const found = await checked(connection, secret, fetch, http);
  return typeof found === "string"
    ? { account: found }
    : found === undefined
      ? {}
      : "account" in found
        ? found
        : { problem: found };
}

/** A check's problem, or the account a service named, with its web host, or nothing to say when it works. */
async function checked(
  connection: KeptConnection,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
  http: boolean,
): Promise<CheckProblem | string | { readonly account: string; readonly web: string } | undefined> {
  const send = (url: string, method: "GET" | "POST" | "PROPFIND", body?: string): Promise<Answer> =>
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
    if (connection.service === "github") {
      // A token answers who it is at GET /user.
      const answer = await sendRequest({
        connection,
        secret,
        request: {
          connection: connection.id,
          url: "user",
          method: "GET",
          headers: githubHeaders,
          as: "text",
        },
        fetch,
        http,
      });
      if (answer.status === 401 || answer.status === 403) return { problem: "unauthorized" };
      if (answer.status !== 200) return { problem: "status", status: answer.status };
      return loginOf(answer.text) ?? { problem: "status", status: answer.status };
    }
    if (connection.service === "slack") {
      // Slack answers 200 always, and `ok` says whether the token works; `auth.test` names whom, and where.
      const answer = await send("auth.test", "POST");
      if (answer.status !== 200) return { problem: "status", status: answer.status };
      let body: unknown;
      try {
        body = JSON.parse(answer.text ?? "");
      } catch {
        return { problem: "status", status: answer.status };
      }
      const who = readWho(body);
      if (who !== undefined) return { account: who.user, web: who.web };
      const error = (body as { error?: unknown } | null)?.error;
      if (typeof error === "string" && refusedErrors.includes(error)) {
        return { problem: "unauthorized" };
      }
      return {
        problem: "unreachable",
        message: `Slack said ${typeof error === "string" ? error : "nothing it could name"}.`,
      };
    }
    if (connection.service === "google-drive") {
      // Drive answers who the token is at about's user.
      const answer = await send("about?fields=user", "GET");
      if (answer.status === 401 || answer.status === 403) return { problem: "unauthorized" };
      if (answer.status !== 200) return { problem: "status", status: answer.status };
      return driveUserOf(answer.text) ?? { problem: "status", status: answer.status };
    }
    if (connection.service === "google-calendar") {
      // The account is the token's email; its principal at Google's CalDAV answers 207 when the token reaches it.
      if (connection.account === "") return { problem: "unauthorized" };
      const answer = await send("", "PROPFIND", principalQuery);
      if (answer.status === 207) return connection.account;
      if (answer.status === 401 || answer.status === 403) return { problem: "unauthorized" };
      return { problem: "status", status: answer.status };
    }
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
