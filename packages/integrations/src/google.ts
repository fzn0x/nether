// Google (ADR 0090): Google Calendar through its CalDAV, and Google Drive's
// API, each reached with an OAuth token. On a server, the admin's own app
// at Google gives it; on the desktop with no server, the person's own
// client of the Desktop type, by loopback. Google's endpoints, the scopes
// each service asks for, and the token endpoint's calls are here, shared by
// the desktop page and the server, with plain fetch and no vendor SDK.
import type { ConnectionSecret, KeptConnection } from "./connections.ts";

/** Where Google's OAuth and APIs are; a test gives a fake's. */
export interface GooglePlace {
  /** Where the person consents in the browser. */
  readonly authorize: string;
  /** Where a code, or a refresh token, gets a token. */
  readonly token: string;
  /** Where a token is revoked. */
  readonly revoke: string;
  /** Google Calendar's CalDAV, under which each calendar's principal and events are. */
  readonly calendar: string;
  /** Google Drive's API. */
  readonly drive: string;
}

/** Google's own. */
export const google: GooglePlace = {
  authorize: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  calendar: "https://apidata.googleusercontent.com/caldav/v2/",
  drive: "https://www.googleapis.com/drive/v3/",
};

/** The services a Google connection is to, each its own consent and scope. */
export const googleServices = ["google-calendar", "google-drive"] as const;
export type GoogleService = (typeof googleServices)[number];

export function isGoogle(service: string): service is GoogleService {
  return (googleServices as readonly string[]).includes(service);
}

/**
 * The scopes each service asks for. Calendar asks for the whole calendar
 * scope, as other CalDAV clients do, since Google's CalDAV guide names no
 * narrower one; Nether only reads with it. Drive asks to read alone: its
 * picker, which `drive.file` would need, is a script of Google's in a
 * frame, which neither the page nor the sandbox runs.
 */
export const googleScopes: Readonly<Record<GoogleService, string>> = {
  "google-calendar": "openid email https://www.googleapis.com/auth/calendar",
  "google-drive": "openid email https://www.googleapis.com/auth/drive.readonly",
};

/** What a start at Google needs. */
export interface GoogleStart {
  readonly place: GooglePlace;
  readonly service: GoogleService;
  readonly clientId: string;
  /** Where Google sends the browser back: the server's callback, or the desktop's loopback. */
  readonly redirect: string;
  readonly state: string;
  /** The PKCE challenge, S256. */
  readonly challenge: string;
}

/**
 * The address the person consents at. It asks for a refresh token, and for
 * the consent screen each time, so that a person who consented before still
 * gets one; and for the one service's scope alone.
 */
export function googleAuthorizeUrl(start: GoogleStart): string {
  const address = new URL(start.place.authorize);
  address.searchParams.set("client_id", start.clientId);
  address.searchParams.set("redirect_uri", start.redirect);
  address.searchParams.set("response_type", "code");
  address.searchParams.set("scope", googleScopes[start.service]);
  address.searchParams.set("state", start.state);
  address.searchParams.set("code_challenge", start.challenge);
  address.searchParams.set("code_challenge_method", "S256");
  address.searchParams.set("access_type", "offline");
  address.searchParams.set("prompt", "consent");
  return address.href;
}

/** An OAuth client at Google: the admin's app, or the person's own of the Desktop type. */
export interface GoogleClient {
  readonly id: string;
  readonly secret: string;
}

/** Tokens as Google gave them, with the email its ID token names. */
export interface GoogleTokens {
  readonly token: string;
  readonly refresh?: string;
  /** When the token expires, in milliseconds. */
  readonly expires?: number;
  readonly email?: string;
}

/** Why Google gave no token, in its words where it says. */
export class GoogleRefused extends Error {
  override readonly name = "GoogleRefused";
  /** Google's error, as `invalid_grant` for a refresh token it no longer takes. */
  readonly error: string;
  constructor(message: string, error: string) {
    super(message);
    this.error = error;
  }
}

function base64UrlText(part: string): string {
  const padded = part.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * The email an ID token names, when Google says it is verified. The token
 * came straight from Google's token endpoint, over TLS, to the client that
 * asked, so its signature is not checked, as OpenID Connect Core 3.1.3.7
 * allows.
 */
export function emailOfIdToken(idToken: unknown): string | undefined {
  if (typeof idToken !== "string") return undefined;
  const payload = idToken.split(".")[1];
  if (payload === undefined) return undefined;
  try {
    const claims: unknown = JSON.parse(base64UrlText(payload));
    if (typeof claims !== "object" || claims === null) return undefined;
    const { email, email_verified: verified } = claims as Record<string, unknown>;
    if (typeof email !== "string" || email === "" || (verified !== true && verified !== "true")) {
      return undefined;
    }
    return email;
  } catch {
    return undefined;
  }
}

/**
 * Asks Google's token endpoint, with the client's secret, for a code's
 * tokens or a refresh token's new token. `fetch` is the server's checked
 * fetch, or Go's on the desktop.
 */
export async function googleTokens(
  place: GooglePlace,
  client: GoogleClient,
  fields: Readonly<Record<string, string>>,
  fetch: typeof globalThis.fetch,
  now: number = Date.now(),
): Promise<GoogleTokens> {
  const body = new URLSearchParams({
    client_id: client.id,
    client_secret: client.secret,
    ...fields,
  });
  const answer = await fetch(place.token, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  let read: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(await answer.text());
    if (typeof value === "object" && value !== null) read = value as Record<string, unknown>;
  } catch {
    // An answer that is not JSON gives no token, as below.
  }
  const token = read.access_token;
  if (!answer.ok || typeof token !== "string" || token === "") {
    const error = typeof read.error === "string" ? read.error : "";
    const said = (
      typeof read.error_description === "string" ? read.error_description : error
    ).replace(/.$/, "");
    throw new GoogleRefused(
      `Google gave no token: ${said === "" ? `it answered ${String(answer.status)}` : said}.`,
      error,
    );
  }
  const refresh = read.refresh_token;
  const expiresIn = read.expires_in;
  const email = emailOfIdToken(read.id_token);
  return {
    token,
    ...(typeof refresh === "string" && refresh !== "" ? { refresh } : {}),
    ...(typeof expiresIn === "number" ? { expires: now + expiresIn * 1000 } : {}),
    ...(email === undefined ? {} : { email }),
  };
}

/** The fields that exchange a code for tokens, with the PKCE verifier. */
export function codeFields(
  code: string,
  redirect: string,
  verifier: string,
): Record<string, string> {
  return {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirect,
    code_verifier: verifier,
  };
}

/** The fields that get a new token for a refresh token, which Google does not rotate. */
export function refreshFields(refresh: string): Record<string, string> {
  return { grant_type: "refresh_token", refresh_token: refresh };
}

/**
 * Revokes a connection's access at Google: its refresh token, which ends
 * the grant and its tokens with it, else its token. What goes wrong is the
 * caller's to log, as the token goes unused either way.
 */
export async function revokeGoogle(
  place: GooglePlace,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const token = secret.refresh ?? secret.token;
  if (token === undefined || token === "") return;
  await fetch(place.revoke, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }).toString(),
  });
}

/** An email as a path's part, as Google's CalDAV names a calendar by its owner's address. */
function pathPart(email: string): string {
  return encodeURIComponent(email).replace(/%40/g, "@");
}

/** What makes a Google connection. */
export interface GoogleInput {
  readonly id: string;
  readonly name: string;
  readonly service: GoogleService;
  /** Who it acts as: the email Google's ID token named. */
  readonly account: string;
  readonly place?: GooglePlace;
}

/**
 * A Google connection: to Google Calendar, at its owner's principal under
 * Google's CalDAV, from which the calendar plugin finds every calendar as it
 * does at any CalDAV server's; or to Google Drive's API. Shown by its
 * account, reaching its API's origin alone.
 */
export function googleConnection(input: GoogleInput): KeptConnection {
  const place = input.place ?? google;
  const calendar = input.service === "google-calendar";
  const named = input.name.trim();
  const kind = calendar ? "Google Calendar" : "Google Drive";
  const address = calendar ? `${place.calendar}${pathPart(input.account)}/user` : place.drive;
  return {
    id: input.id,
    service: input.service,
    name: named !== "" ? named : input.account !== "" ? `${kind} (${input.account})` : kind,
    account: input.account,
    address,
    web: calendar ? "calendar.google.com" : "drive.google.com",
    origins: [new URL(address).origin],
  };
}

/** Who a Drive connection acts as, as `GET /drive/v3/about?fields=user` answers: its email. */
export function driveUserOf(text: string | undefined): string | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    const user =
      typeof value === "object" && value !== null ? (value as { user?: unknown }).user : undefined;
    const email =
      typeof user === "object" && user !== null
        ? (user as { emailAddress?: unknown }).emailAddress
        : undefined;
    return typeof email === "string" && email !== "" ? email : undefined;
  } catch {
    return undefined;
  }
}

/** How long before a token expires it is refreshed. */
export const refreshAhead = 60_000;

/** Whether a secret's token is to be refreshed before it is sent. */
export function needsRefresh(secret: ConnectionSecret, now: number = Date.now()): boolean {
  return (
    secret.refresh !== undefined &&
    secret.expires !== undefined &&
    secret.expires - refreshAhead <= now
  );
}
