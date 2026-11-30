// Slack (ADR 0090): a connection acts as a person in one workspace, by a
// user token, with the user scopes that read the conversations they are
// in and name the people and channels there. On a server, the admin's own
// Slack app gives the token, by OAuth v2 with PKCE; on the desktop with no
// server, the person pastes a user token of a Slack app they made and
// installed, since Slack allows no loopback address to come back to. Its
// endpoints and calls are here, shared by the desktop page and the server.
import type { ConnectionSecret, KeptConnection } from "./connections.ts";

/** Where Slack's OAuth and Web API are; a test gives a fake's. */
export interface SlackPlace {
  /** Where the person consents in the browser. */
  readonly authorize: string;
  /** Slack's Web API, under which each method is, as `auth.test`. */
  readonly api: string;
}

/** Slack's own. */
export const slack: SlackPlace = {
  authorize: "https://slack.com/oauth/v2/authorize",
  api: "https://slack.com/api/",
};

/**
 * The user scopes a connection asks for: the history of the conversations
 * the person is in, to read a message and its thread; the names of
 * channels and private channels, for where a message is; and the people,
 * for who wrote it and whom it mentions. Nether only reads.
 */
export const slackScopes = [
  "channels:history",
  "groups:history",
  "im:history",
  "mpim:history",
  "channels:read",
  "groups:read",
  "users:read",
] as const;

/** What a start at Slack needs. */
export interface SlackStart {
  readonly place: SlackPlace;
  readonly clientId: string;
  readonly redirect: string;
  readonly state: string;
  /** The PKCE challenge, S256. */
  readonly challenge: string;
}

/** The address the person consents at: the user scopes alone, no bot's. */
export function slackAuthorizeUrl(start: SlackStart): string {
  const address = new URL(start.place.authorize);
  address.searchParams.set("client_id", start.clientId);
  address.searchParams.set("user_scope", slackScopes.join(","));
  address.searchParams.set("redirect_uri", start.redirect);
  address.searchParams.set("state", start.state);
  address.searchParams.set("code_challenge", start.challenge);
  address.searchParams.set("code_challenge_method", "S256");
  return address.href;
}

/**
 * The address a workspace's owner adds Nether to a Slack channel at: the
 * `incoming-webhook` scope alone, a bot's, with which Slack asks the person
 * to pick a channel, and gives an address that posts to it (ADR 0090).
 */
export function slackInstallUrl(start: SlackStart): string {
  const address = new URL(start.place.authorize);
  address.searchParams.set("client_id", start.clientId);
  address.searchParams.set("scope", "incoming-webhook");
  address.searchParams.set("redirect_uri", start.redirect);
  address.searchParams.set("state", start.state);
  address.searchParams.set("code_challenge", start.challenge);
  address.searchParams.set("code_challenge_method", "S256");
  return address.href;
}

/** Why Slack gave no token, or answered `ok: false`, in its own error's words. */
export class SlackRefused extends Error {
  override readonly name = "SlackRefused";
  /** Slack's error, as `invalid_auth`. */
  readonly error: string;
  constructor(message: string, error: string) {
    super(message);
    this.error = error;
  }
}

/** The errors Slack gives for a token it no longer takes. */
export const refusedErrors: readonly string[] = [
  "invalid_auth",
  "not_authed",
  "token_revoked",
  "token_expired",
  "account_inactive",
];

/** A user token as Slack gave it. */
export interface SlackTokens {
  readonly token: string;
  readonly refresh?: string;
  /** When the token expires, in milliseconds, where the app rotates its tokens. */
  readonly expires?: number;
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** A method's answer, read: its JSON when Slack says `ok`, else why not. */
async function readAnswer(
  answer: Response,
  method: string,
): Promise<Readonly<Record<string, unknown>>> {
  let body: Readonly<Record<string, unknown>> = {};
  try {
    body = record(JSON.parse(await answer.text()));
  } catch {
    // An answer that is not JSON says nothing, as below.
  }
  if (!answer.ok || body.ok !== true) {
    const error = typeof body.error === "string" ? body.error : "";
    throw new SlackRefused(
      `Slack's ${method} said ${error === "" ? `nothing, answering ${String(answer.status)}` : error}.`,
      error,
    );
  }
  return body;
}

/**
 * Asks `oauth.v2.access`, with the client's secret, for a code's user token
 * or a refresh token's new one. Slack gives a user token in `authed_user`
 * for a code, and at the top for a refresh of a rotating one.
 */
export async function slackTokens(
  place: SlackPlace,
  client: { readonly id: string; readonly secret: string },
  fields: Readonly<Record<string, string>>,
  fetch: typeof globalThis.fetch,
  now: number = Date.now(),
): Promise<SlackTokens> {
  const answer = await fetch(new URL("oauth.v2.access", place.api).href, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      ...fields,
    }).toString(),
  });
  const body = await readAnswer(answer, "oauth.v2.access");
  const user = record(body.authed_user);
  const given = typeof user.access_token === "string" ? user : body;
  const token = given.access_token;
  if (typeof token !== "string" || token === "") {
    throw new SlackRefused("Slack gave no user token.", "");
  }
  const refresh = given.refresh_token;
  const expiresIn = given.expires_in;
  return {
    token,
    ...(typeof refresh === "string" && refresh !== "" ? { refresh } : {}),
    ...(typeof expiresIn === "number" ? { expires: now + expiresIn * 1000 } : {}),
  };
}

/** What adding Nether to a channel gave: the address that posts there, the channel, the workspace, and the app's token. */
export interface SlackInstall {
  readonly token: string;
  /** The incoming webhook's address, which is its secret. */
  readonly webhook: string;
  /** The channel it posts to, as `#launch`. */
  readonly channel: string;
  /** The Slack workspace's name, as `Acme`. */
  readonly team: string;
}

/** Exchanges an Add to Slack's code, with the client's secret and the verifier, for its incoming webhook. */
export async function slackInstall(
  place: SlackPlace,
  client: { readonly id: string; readonly secret: string },
  fields: Readonly<Record<string, string>>,
  fetch: typeof globalThis.fetch,
): Promise<SlackInstall> {
  const answer = await fetch(new URL("oauth.v2.access", place.api).href, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      ...fields,
    }).toString(),
  });
  const body = await readAnswer(answer, "oauth.v2.access");
  const hook = record(body.incoming_webhook);
  const webhook = typeof hook.url === "string" ? hook.url : "";
  let parsed: URL | undefined;
  try {
    parsed = new URL(webhook);
  } catch {
    parsed = undefined;
  }
  if (parsed === undefined || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    throw new SlackRefused("Slack gave no channel's address.", "");
  }
  const channel = typeof hook.channel === "string" ? hook.channel : "";
  return {
    token: typeof body.access_token === "string" ? body.access_token : "",
    webhook: parsed.href,
    channel: channel === "" || channel.startsWith("#") ? channel : `#${channel}`,
    team: typeof record(body.team).name === "string" ? (record(body.team).name as string) : "",
  };
}

/** Whom a token acts as, and its workspace's address, as `auth.test` says. */
export interface SlackWho {
  /** The person's name there, as `ada`. */
  readonly user: string;
  /** The workspace's name, as `Acme`. */
  readonly team: string;
  /** The workspace's host, as `acme.slack.com`. */
  readonly web: string;
}

/** What `auth.test` answered, read; none when it does not name a workspace. */
export function readWho(value: unknown): SlackWho | undefined {
  const body = record(value);
  if (body.ok !== true || typeof body.url !== "string") return undefined;
  let web: string;
  try {
    web = new URL(body.url).host;
  } catch {
    return undefined;
  }
  return {
    user: typeof body.user === "string" ? body.user : "",
    team: typeof body.team === "string" ? body.team : "",
    web,
  };
}

/** Asks `auth.test` whom a token acts as. */
export async function slackWho(
  place: SlackPlace,
  token: string,
  fetch: typeof globalThis.fetch,
): Promise<SlackWho> {
  const answer = await fetch(new URL("auth.test", place.api).href, {
    method: "POST",
    headers: { accept: "application/json", authorization: `Bearer ${token}` },
  });
  const who = readWho(await readAnswer(answer, "auth.test"));
  if (who === undefined) throw new SlackRefused("Slack named no workspace for the token.", "");
  return who;
}

/** Revokes a token at Slack, by `auth.revoke`; what goes wrong is the caller's to log. */
export async function revokeSlack(
  place: SlackPlace,
  secret: ConnectionSecret,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  if (secret.token === undefined || secret.token === "") return;
  await fetch(new URL("auth.revoke", place.api).href, {
    method: "POST",
    headers: { authorization: `Bearer ${secret.token}` },
  });
}

/** What makes a Slack connection. */
export interface SlackInput {
  readonly id: string;
  readonly name: string;
  /** Who it acts as, once the check has said, as `ada`. */
  readonly account?: string;
  /** Its workspace's host, as `acme.slack.com`, once the check has said. */
  readonly web?: string;
  readonly place?: SlackPlace;
}

/**
 * A Slack connection: reaching Slack's Web API, its links at its
 * workspace's host, and named by its person and workspace once known.
 */
export function slackConnection(input: SlackInput): KeptConnection {
  const place = input.place ?? slack;
  const account = input.account ?? "";
  const web = input.web ?? "";
  const named = input.name.trim();
  return {
    id: input.id,
    service: "slack",
    name:
      named !== "" ? named : web !== "" ? `Slack (${web.replace(/\.slack\.com$/, "")})` : "Slack",
    account,
    address: place.api,
    web,
    origins: [new URL(place.api).origin],
  };
}
