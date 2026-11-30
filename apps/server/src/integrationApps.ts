// OAuth with the admin's own apps (ADR 0090). An instance admin registers
// the organization's app at a service, GitHub, Google or Slack, and gives the console
// its client's ID and secret, sealed with NETHER_SECRET_KEY, or pins them
// by the environment. A person connects through it: the server starts with
// a random state and a PKCE verifier, the service sends the browser back
// to the callback with a code, the server exchanges it and asks whom it
// reached, and the callback's page asks before anything is kept: "Connect
// GitHub account octocat to ada@example.org on nether.example.org?", since
// a service approves a returning person without a screen. Connect keeps the
// connection; Cancel, or ten minutes unanswered, revokes the token. Tokens
// that expire are refreshed under a lock on their connection, so two nodes
// never spend a refresh token that rotates, and revoked when removed. One
// Google app connects both Google Calendar and Google Drive, each its own
// start, consent and scope, through one callback. Slack's app gives a user
// token, with the user scopes alone, which acts as the person; and, for a
// workspace's owner, Add to Slack: an incoming webhook to a channel they
// pick, which the server keeps as a webhook of Slack's format.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type ConnectionSecret,
  type GooglePlace,
  type GoogleService,
  type KeptConnection,
  codeFields,
  githubConnection,
  githubHeaders,
  githubPlace,
  google,
  googleAuthorizeUrl,
  googleConnection,
  googleServices,
  googleTokens,
  identify,
  isGoogle,
  loginOf,
  needsRefresh,
  readSecret,
  refreshFields,
  revokeGoogle,
  revokeSlack,
  type SlackPlace,
  slack,
  slackAuthorizeUrl,
  slackConnection,
  slackInstall,
  slackInstallUrl,
  slackTokens,
  slackWho,
  writeSecret,
} from "@nether/integrations";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppPin } from "./config.ts";
import { type Database, type Queryable, type Row, readText, readTextOrNull } from "./db.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";
import { fail, uuidField } from "./http.ts";
import { relayFetch } from "./integrations.ts";
import { newSecret } from "./outbound.ts";
import { eventTypes } from "./outbox.ts";
import type { Permissions } from "./places.ts";
import { insertWebhook, webhookManager } from "./webhooks.ts";
import { type PrivatePolicy, type Resolver, checkedFetch } from "./outbound.ts";
import { type Seal, SealedElsewhere, sealWith } from "./secrets.ts";
import { accountOf, signedIn } from "./sessions.ts";

/** The services the console sets an app for, as far as these parts build them. */
export const appServices = ["github", "google", "slack"] as const;
export type AppService = (typeof appServices)[number];

/** The services a person connects to through an app, each its own start: one Google app gives both of Google's. */
export const startServices = ["github", ...googleServices, "slack", "slack-webhook"] as const;
export type StartService = (typeof startServices)[number];

/** The app a connection's service is made through. */
export function appFor(service: string): AppService | undefined {
  if (service === "github" || service === "slack") return service;
  if (service === "slack-webhook") return "slack";
  return isGoogle(service) ? "google" : undefined;
}

/** Each app's name, and its variables, which pin it. */
const appNames: Readonly<Record<AppService, string>> = {
  github: "GitHub",
  google: "Google",
  slack: "Slack",
};
const appVariables: Readonly<Record<AppService, string>> = {
  github: "NETHER_GITHUB_CLIENT_ID and NETHER_GITHUB_CLIENT_SECRET",
  google: "NETHER_GOOGLE_CLIENT_ID and NETHER_GOOGLE_CLIENT_SECRET",
  slack: "NETHER_SLACK_CLIENT_ID and NETHER_SLACK_CLIENT_SECRET",
};
/** What the callback's page says Nether does with a connection. */
const useOf: Readonly<Record<StartService, string>> = {
  github: "Nether reads issues and pull requests with it, for you alone.",
  "google-calendar": "Nether reads your calendars with it, for you alone, and never changes them.",
  "google-drive": "Nether reads the Drive files you link with it, for you alone.",
  slack: "Nether reads the messages and threads you link with it, for you alone.",
  "slack-webhook":
    "Nether posts the titles and paths of the notes changed there, and never their text, to that channel.",
};
const serviceNames: Readonly<Record<StartService, string>> = {
  github: "GitHub",
  "google-calendar": "Google Calendar",
  "google-drive": "Google Drive",
  slack: "Slack",
  "slack-webhook": "Slack",
};

export interface AppsOptions {
  /** Whether NETHER_INTEGRATIONS leaves integrations on. */
  readonly on: boolean;
  readonly privatePolicy: PrivatePolicy;
  readonly secretKey: Buffer | null;
  /** The address people reach the server at, which the callback is under. */
  readonly publicUrl: string | null;
  readonly pinned: {
    readonly github?: AppPin;
    readonly google?: AppPin;
    readonly slack?: AppPin;
  };
  readonly events: ServerEvents;
  readonly resolve?: Resolver;
  /** Where Google's OAuth and APIs are: Google's own, unless a test gives a fake's. */
  readonly google?: GooglePlace;
  /** Where Slack's OAuth and Web API are: Slack's own, unless a test gives a fake's. */
  readonly slack?: SlackPlace;
  /** Whether advanced permissions hold (ADR 0089), which say who manages a workspace's webhooks. */
  readonly permissions?: Permissions;
}

/** How long a start may take, from the app's ask to the callback page's answer. */
export const startMinutes = 10;
/** An app, with its secret open. */
interface App {
  readonly service: AppService;
  readonly clientId: string;
  readonly clientSecret: string;
  /** As `https://github.com`, or an Enterprise Server's; empty for Google. */
  readonly url: string;
  readonly pinned: boolean;
}

/** The address an app is at when the console names none: github.com for GitHub, none for Google. */
const defaultUrl = (service: AppService) => (service === "github" ? "https://github.com" : "");

/** Where GitHub's OAuth and API are, for an app's address. */
function githubAt(url: string): {
  readonly authorize: string;
  readonly token: string;
  readonly api: string;
  readonly server: URL | undefined;
} {
  const base = new URL(url);
  const server = base.host === "github.com" ? undefined : base;
  return {
    authorize: new URL("/login/oauth/authorize", base).href,
    token: new URL("/login/oauth/access_token", base).href,
    api: githubPlace(server).api,
    server,
  };
}

const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const random = () => randomBytes(32).toString("base64url");

/** Tokens as a service gave them. */
interface Tokens {
  readonly token: string;
  readonly refresh?: string;
  readonly expires?: number;
  /** The web host the account is at, where the service says which, as a Slack workspace's. */
  readonly web?: string;
  /** Add to Slack's incoming webhook, its channel and its Slack workspace. */
  readonly webhook?: string;
  readonly channel?: string;
  readonly team?: string;
}

/** Tokens as a connection keeps them, without what only the start needs. */
function secretOf({ token, refresh, expires }: Tokens): ConnectionSecret {
  return {
    token,
    ...(refresh === undefined ? {} : { refresh }),
    ...(expires === undefined ? {} : { expires }),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A page of the server's own, for the callback and its answer: no script, no style, forms to itself alone. */
function page(reply: FastifyReply, status: number, title: string, body: string): FastifyReply {
  return reply
    .code(status)
    .header(
      "content-security-policy",
      "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    )
    .header("cache-control", "no-store")
    .header("referrer-policy", "no-referrer")
    .type("text/html; charset=utf-8")
    .send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`,
    );
}

/** What the apps reach of the admin's apps: refreshing and revoking the tokens of connections made through them. */
export interface AppTokens {
  /** A connection's secret with a token good for a while yet, refreshed and kept if it was not. */
  fresh(
    connection: { readonly id: string; readonly service: string },
    secret: ConnectionSecret,
    force?: boolean,
  ): Promise<ConnectionSecret>;
  /** Revokes a removed connection's token at its service, where it was made through an app. */
  revoke(service: string, secret: ConnectionSecret): Promise<void>;
  /** The services a person may connect to through an app here. */
  startable(): Promise<readonly AppService[]>;
}

export function registerIntegrationApps(
  app: FastifyInstance,
  db: Database,
  options: AppsOptions,
): AppTokens {
  const account = signedIn(db);
  const seal: Seal | undefined =
    options.secretKey === null ? undefined : sealWith(options.secretKey);
  const { events } = options;
  const fetcher = checkedFetch({
    policy: options.privatePolicy,
    allowedBy: "NETHER_INTEGRATIONS_PRIVATE",
    timeout: 15_000,
    limit: 1_000_000,
    ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
  });
  const googlePlace = options.google ?? google;
  const permissionsOf = (): Permissions => {
    if (options.permissions === undefined)
      throw new Error("Webhooks need the server's permissions.");
    return options.permissions;
  };
  // Google's calls, through the relay's checks: its token endpoint and its APIs.
  const googleFetch = relayFetch(options.privatePolicy, options.resolve);
  const slackPlace = options.slack ?? slack;
  const http = options.privatePolicy !== false;
  const callbackOf = (service: AppService) =>
    options.publicUrl === null ? null : `${options.publicUrl}/api/integrations/${service}/callback`;

  /** An app, the environment's first, else the console's; none when neither set one, or its secret does not open. */
  async function appOf(service: AppService): Promise<App | undefined> {
    const pin = options.pinned[service];
    if (pin !== undefined) return { service, ...pin, pinned: true };
    if (seal === undefined) return undefined;
    const { rows } = await db.query(
      "SELECT client_id, secret_box, url FROM integration_apps WHERE service = $1",
      [service],
    );
    const row = rows[0];
    if (row === undefined || !(row.secret_box instanceof Uint8Array)) return undefined;
    try {
      return {
        service,
        clientId: readText(row, "client_id"),
        clientSecret: seal.open(row.secret_box, `app ${service}`),
        url: readText(row, "url") || defaultUrl(service),
        pinned: false,
      };
    } catch (error) {
      if (error instanceof SealedElsewhere) return undefined;
      throw error;
    }
  }

  async function startable(): Promise<readonly AppService[]> {
    if (!options.on || seal === undefined || options.publicUrl === null) return [];
    const found: AppService[] = [];
    for (const service of appServices)
      if ((await appOf(service)) !== undefined) found.push(service);
    return found;
  }

  /** Asks GitHub's token endpoint, with the client's secret. */
  async function tokenCall(gitHub: App, fields: Readonly<Record<string, string>>): Promise<Tokens> {
    const answer = await fetcher(githubAt(gitHub.url).token, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": "Nether",
      },
      body: JSON.stringify({
        client_id: gitHub.clientId,
        client_secret: gitHub.clientSecret,
        ...fields,
      }),
    });
    const body = (await answer.json().catch(() => ({}))) as Record<string, unknown>;
    const token = body.access_token;
    if (!answer.ok || typeof token !== "string" || token === "") {
      const said = typeof body.error_description === "string" ? body.error_description : body.error;
      throw new Error(
        `GitHub gave no token: ${typeof said === "string" ? said : `it answered ${String(answer.status)}`}.`,
      );
    }
    const refresh = body.refresh_token;
    const expiresIn = body.expires_in;
    return {
      token,
      ...(typeof refresh === "string" && refresh !== "" ? { refresh } : {}),
      ...(typeof expiresIn === "number" ? { expires: Date.now() + expiresIn * 1000 } : {}),
    };
  }

  /** Whom a GitHub token acts as: its login. */
  async function whoIs(gitHub: App, token: string): Promise<string> {
    const answer = await fetcher(`${githubAt(gitHub.url).api}user`, {
      headers: { ...githubHeaders, authorization: `Bearer ${token}` },
    });
    const login = loginOf(await answer.text());
    if (!answer.ok || login === undefined) {
      throw new Error(
        `GitHub did not say whom the token acts as: it answered ${String(answer.status)}.`,
      );
    }
    return login;
  }

  /** Revokes tokens at Google; what goes wrong is logged, as they go unused either way. */
  async function revokeAtGoogle(secret: ConnectionSecret): Promise<void> {
    try {
      await revokeGoogle(googlePlace, secret, googleFetch);
    } catch (error) {
      app.log.warn({ err: error }, "Could not revoke a token at Google");
    }
  }

  /** Revokes a start's or a connection's tokens at the service they came from. */
  async function revokeWith(service: string, tokens: ConnectionSecret): Promise<void> {
    const which = appFor(service);
    if (which === undefined || tokens.token === undefined) return;
    const made = await appOf(which);
    if (made === undefined) return;
    if (which === "google") await revokeAtGoogle(tokens);
    else if (which === "slack") await revokeAtSlack(tokens);
    else await revokeAt(made, tokens.token);
  }

  /** Revokes a token at Slack; what goes wrong is logged, as the token goes unused either way. */
  async function revokeAtSlack(secret: ConnectionSecret): Promise<void> {
    try {
      await revokeSlack(slackPlace, secret, googleFetch);
    } catch (error) {
      app.log.warn({ err: error }, "Could not revoke a token at Slack");
    }
  }

  /** Whom Google's token acts as, checked at its service: the email its ID token named. */
  async function googleAccount(
    service: GoogleService,
    email: string | undefined,
    token: string,
  ): Promise<string> {
    if (email === undefined) throw new Error("Google named no verified email for the account.");
    const connection = googleConnection({
      id: "",
      name: "",
      service,
      account: email,
      place: googlePlace,
    });
    const checked = await identify(connection, { token }, googleFetch, http);
    if (checked.problem !== undefined) {
      const { problem } = checked;
      throw new Error(
        problem.problem === "status"
          ? `${serviceNames[service]} answered ${String(problem.status)}.`
          : problem.problem === "unreachable"
            ? `${serviceNames[service]} could not be reached: ${problem.message}`
            : `${serviceNames[service]} refused the token.`,
      );
    }
    return checked.account ?? email;
  }

  /** Revokes a token at GitHub; what goes wrong is logged, as the token goes unused either way. */
  async function revokeAt(gitHub: App, token: string): Promise<void> {
    const basic = Buffer.from(`${gitHub.clientId}:${gitHub.clientSecret}`).toString("base64");
    try {
      await fetcher(
        `${githubAt(gitHub.url).api}applications/${encodeURIComponent(gitHub.clientId)}/token`,
        {
          method: "DELETE",
          headers: {
            ...githubHeaders,
            authorization: `Basic ${basic}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ access_token: token }),
        },
      );
    } catch (error) {
      app.log.warn({ err: error }, "Could not revoke a token at GitHub");
    }
  }

  /** A start's tokens, opened. */
  function tokensOf(row: Row): Tokens | undefined {
    if (seal === undefined || !(row.tokens_box instanceof Uint8Array)) return undefined;
    try {
      const opened = seal.open(row.tokens_box, `start ${readText(row, "id")}`);
      const secret = readSecret(opened);
      const { web, webhook, channel, team } = JSON.parse(opened) as Record<string, unknown>;
      return secret.token === undefined
        ? undefined
        : {
            token: secret.token,
            ...(secret.refresh === undefined ? {} : { refresh: secret.refresh }),
            ...(secret.expires === undefined ? {} : { expires: secret.expires }),
            ...(typeof web === "string" ? { web } : {}),
            ...(typeof webhook === "string" ? { webhook } : {}),
            ...(typeof channel === "string" ? { channel } : {}),
            ...(typeof team === "string" ? { team } : {}),
          };
    } catch {
      return undefined;
    }
  }

  /** Ends starts left unanswered past their time, revoking what they hold. */
  async function expire(): Promise<void> {
    const { rows } = await db.query(
      `UPDATE integration_starts SET outcome = 'expired', message = 'Ten minutes passed with no answer.'
        WHERE outcome IS NULL AND expires_at < now()
        RETURNING id, service, tokens_box`,
    );
    for (const row of rows) {
      const tokens = tokensOf(row);
      if (tokens !== undefined) await revokeWith(readText(row, "service"), tokens);
    }
    await db.query(
      "UPDATE integration_starts SET tokens_box = NULL WHERE outcome IS NOT NULL AND tokens_box IS NOT NULL",
    );
    await db.query("DELETE FROM integration_starts WHERE expires_at < now() - interval '1 day'");
  }

  // The console's Integrations page, for instance admins, in every build (ADR 0090).
  app.get("/api/instance/integrations", { preHandler: account }, async (request, reply) => {
    const me = accountOf(request);
    if (!me.instanceAdmin) return fail(reply, 403, "Only this server's admins set its apps.");
    const { rows } = await db.query("SELECT service, client_id, url FROM integration_apps");
    return {
      on: options.on,
      keepsSecrets: seal !== undefined,
      publicUrl: options.publicUrl,
      apps: appServices.map((service) => {
        const pin = options.pinned[service];
        const row = rows.find((each) => readText(each, "service") === service);
        return {
          service,
          pinned: pin !== undefined,
          clientId: pin?.clientId ?? (row === undefined ? "" : readText(row, "client_id")),
          hasSecret: pin !== undefined || row !== undefined,
          url: pin?.url ?? (row === undefined ? defaultUrl(service) : readText(row, "url")),
          callback: callbackOf(service),
        };
      }),
    };
  });

  app.put<{
    Params: { service: string };
    Body: { readonly clientId: string; readonly secret?: string; readonly url?: string };
  }>(
    "/api/instance/integrations/:service",
    {
      schema: {
        params: {
          type: "object",
          required: ["service"],
          properties: { service: { type: "string", enum: [...appServices] } },
        },
        body: {
          type: "object",
          required: ["clientId"],
          additionalProperties: false,
          properties: {
            clientId: { type: "string", minLength: 1, maxLength: 200, pattern: "^\\S+$" },
            secret: { type: "string", maxLength: 500 },
            url: { type: "string", maxLength: 300 },
          },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      const service = request.params.service as AppService;
      if (!me.instanceAdmin) return fail(reply, 403, "Only this server's admins set its apps.");
      if (options.pinned[service] !== undefined) {
        return fail(reply, 409, `The environment sets this app: change ${appVariables[service]}.`);
      }
      if (seal === undefined) {
        return fail(
          reply,
          409,
          "This server keeps no secrets: its admin sets NETHER_SECRET_KEY first.",
        );
      }
      // Google's app is at Google's alone; GitHub's at github.com or an Enterprise Server.
      let origin = "";
      if (service === "github") {
        let url: URL;
        try {
          url = new URL((request.body.url ?? "").trim() || "https://github.com");
        } catch {
          return fail(
            reply,
            400,
            "GitHub's address is https://github.com, or an Enterprise Server's.",
          );
        }
        // http:// only for an Enterprise Server on a network NETHER_INTEGRATIONS_PRIVATE allows.
        const scheme =
          url.protocol === "https:" ||
          (url.protocol === "http:" && options.privatePolicy !== false);
        if (!scheme || url.pathname.replace(/\/+$/, "") !== "" || url.search !== "") {
          return fail(
            reply,
            400,
            "GitHub's address is https://github.com, or an Enterprise Server's.",
          );
        }
        origin = url.origin;
      }
      const clientId = request.body.clientId.trim();
      const secret = request.body.secret ?? "";
      const changed = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          "SELECT client_id, secret_box, url FROM integration_apps WHERE service = $1 FOR UPDATE",
          [service],
        );
        const before = rows[0];
        if (before === undefined && secret === "") return "secret" as const;
        await tx.query(
          `INSERT INTO integration_apps (service, client_id, secret_box, url) VALUES ($1, $2, $3, $4)
           ON CONFLICT (service) DO UPDATE
             SET client_id = $2, secret_box = $3, url = $4, updated_at = now()`,
          [
            service,
            clientId,
            secret === "" ? before?.secret_box : seal.seal(secret, `app ${service}`),
            origin,
          ],
        );
        await events.emit(
          tx,
          {
            action: "integration.app_changed",
            actor: accountActor(me.id),
            target: { type: "integration_app", id: service, name: service },
            details: {
              from:
                before === undefined
                  ? null
                  : { clientId: readText(before, "client_id"), url: readText(before, "url") },
              to: { clientId, url: origin },
              secretChanged: secret !== "",
            },
          },
          originOf(request),
        );
        return "kept" as const;
      });
      if (changed === "secret") return fail(reply, 400, "A new app needs its client's secret.");
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { service: string } }>(
    "/api/instance/integrations/:service",
    {
      schema: {
        params: {
          type: "object",
          required: ["service"],
          properties: { service: { type: "string", enum: [...appServices] } },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      const service = request.params.service as AppService;
      if (!me.instanceAdmin) return fail(reply, 403, "Only this server's admins set its apps.");
      if (options.pinned[service] !== undefined) {
        return fail(reply, 409, "The environment sets this app: unset its variables.");
      }
      await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          "DELETE FROM integration_apps WHERE service = $1 RETURNING client_id, url",
          [service],
        );
        const before = rows[0];
        if (before === undefined) return;
        await events.emit(
          tx,
          {
            action: "integration.app_changed",
            actor: accountActor(me.id),
            target: { type: "integration_app", id: service, name: service },
            details: {
              from: { clientId: readText(before, "client_id"), url: readText(before, "url") },
              to: null,
              secretChanged: true,
            },
          },
          originOf(request),
        );
      });
      return reply.code(204).send();
    },
  );

  // A person's start: an address at the service, and an ID to wait on.
  app.post<{ Params: { service: string } }>(
    "/api/integrations/:service/start",
    {
      schema: {
        params: {
          type: "object",
          required: ["service"],
          properties: { service: { type: "string", enum: [...startServices] } },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      const service = request.params.service as StartService;
      const which = appFor(service) ?? "github";
      if (!options.on) return fail(reply, 403, "This server's admin has turned integrations off.");
      const callback = callbackOf(which);
      const made = await appOf(which);
      if (seal === undefined || callback === null || made === undefined) {
        return fail(reply, 409, `This server's admin has set up no ${appNames[which]} app.`);
      }
      // Add to Slack is for a workspace whose webhooks the person manages.
      let workspace: string | null = null;
      if (service === "slack-webhook") {
        const asked = (request.body as { workspace?: unknown } | undefined)?.workspace;
        if (typeof asked !== "string" || !uuidPattern.test(asked)) {
          return fail(reply, 400, "Add to Slack names the workspace whose notes it tells of.");
        }
        const managed = await webhookManager(db, permissionsOf(), me.id, asked);
        if (typeof managed !== "string") return fail(reply, managed[0], managed[1]);
        workspace = managed;
      }
      await expire();
      const id = randomUUID();
      const state = random();
      const verifier = random();
      await db.query(
        `INSERT INTO integration_starts
           (id, user_id, service, state_hash, verifier_box, expires_at, workspace_id)
         VALUES ($1, $2, $3, $4, $5, now() + $6::integer * interval '1 minute', $7)`,
        [
          id,
          me.id,
          service,
          hash(state),
          seal.seal(verifier, `start ${id}`),
          startMinutes,
          workspace,
        ],
      );
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      if (service === "slack-webhook") {
        const address = slackInstallUrl({
          place: slackPlace,
          clientId: made.clientId,
          redirect: callback,
          state,
          challenge,
        });
        return reply.code(201).send({ id, address });
      }
      if (service === "slack") {
        const address = slackAuthorizeUrl({
          place: slackPlace,
          clientId: made.clientId,
          redirect: callback,
          state,
          challenge,
        });
        return reply.code(201).send({ id, address });
      }
      if (isGoogle(service)) {
        const address = googleAuthorizeUrl({
          place: googlePlace,
          service,
          clientId: made.clientId,
          redirect: callback,
          state,
          challenge,
        });
        return reply.code(201).send({ id, address });
      }
      const address = new URL(githubAt(made.url).authorize);
      address.searchParams.set("client_id", made.clientId);
      address.searchParams.set("redirect_uri", callback);
      address.searchParams.set("scope", "repo");
      address.searchParams.set("state", state);
      address.searchParams.set("code_challenge", challenge);
      address.searchParams.set("code_challenge_method", "S256");
      address.searchParams.set("allow_signup", "false");
      return reply.code(201).send({ id, address: address.href });
    },
  );

  app.get<{ Params: { start: string } }>(
    "/api/integrations/starts/:start",
    {
      schema: { params: { type: "object", required: ["start"], properties: { start: uuidField } } },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      await expire();
      const { rows } = await db.query(
        `SELECT outcome, message, connection_id, tokens_box IS NOT NULL AS answered
           FROM integration_starts WHERE id = $1 AND user_id = $2`,
        [request.params.start.toLowerCase(), me.id],
      );
      const row = rows[0];
      if (row === undefined) return fail(reply, 404, "There is no such start.");
      const outcome = readTextOrNull(row, "outcome");
      return {
        status: outcome ?? (row.answered === true ? "asking" : "waiting"),
        ...(readTextOrNull(row, "message") === null ? {} : { message: readText(row, "message") }),
        ...(readTextOrNull(row, "connection_id") === null
          ? {}
          : { connection: readText(row, "connection_id") }),
      };
    },
  );

  /** A code's tokens, and whom they act as at the start's service. */
  async function exchange(
    service: StartService,
    made: App,
    code: string,
    callback: string,
    verifier: string,
  ): Promise<{ readonly tokens: Tokens; readonly account: string }> {
    if (isGoogle(service)) {
      const given = await googleTokens(
        googlePlace,
        { id: made.clientId, secret: made.clientSecret },
        codeFields(code, callback, verifier),
        googleFetch,
      );
      const tokens: Tokens = {
        token: given.token,
        ...(given.refresh === undefined ? {} : { refresh: given.refresh }),
        ...(given.expires === undefined ? {} : { expires: given.expires }),
      };
      try {
        return { tokens, account: await googleAccount(service, given.email, given.token) };
      } catch (error) {
        // Tokens that reach nothing are given back at once.
        await revokeAtGoogle(tokens);
        throw error;
      }
    }
    if (service === "slack-webhook") {
      const given = await slackInstall(
        slackPlace,
        { id: made.clientId, secret: made.clientSecret },
        { code, redirect_uri: callback, code_verifier: verifier },
        googleFetch,
      );
      return {
        tokens: {
          token: given.token,
          webhook: given.webhook,
          channel: given.channel,
          team: given.team,
        },
        account: given.channel,
      };
    }
    if (service === "slack") {
      const given = await slackTokens(
        slackPlace,
        { id: made.clientId, secret: made.clientSecret },
        { code, redirect_uri: callback, code_verifier: verifier },
        googleFetch,
      );
      try {
        const who = await slackWho(slackPlace, given.token, googleFetch);
        return { tokens: { ...given, web: who.web }, account: who.user };
      } catch (error) {
        // A token that names no one is given back at once.
        await revokeAtSlack(given);
        throw error;
      }
    }
    const tokens = await tokenCall(made, { code, redirect_uri: callback, code_verifier: verifier });
    return { tokens, account: await whoIs(made, tokens.token) };
  }

  // The service sends the browser back here with its code: the server
  // exchanges it, learns whom it reached, and the page asks.
  app.get<{ Params: { service: string }; Querystring: Record<string, string | undefined> }>(
    "/api/integrations/:service/callback",
    {
      schema: {
        params: {
          type: "object",
          required: ["service"],
          properties: { service: { type: "string", enum: [...appServices] } },
        },
      },
    },
    async (request, reply) => {
      const which = request.params.service as AppService;
      const { state, code, error } = request.query;
      const notConnected = (message: string) =>
        page(reply, 400, "Not connected", `<p>${escapeHtml(message)}</p><p>Go back to Nether.</p>`);
      if (seal === undefined || typeof state !== "string" || state === "") {
        return notConnected("This address was not opened by Nether.");
      }
      // The start is taken by its state, once, and only for one of this app's services.
      const { rows } = await db.query(
        `UPDATE integration_starts SET state_hash = state_hash || '.taken'
          WHERE state_hash = $1 AND service = ANY($2::text[]) AND outcome IS NULL AND expires_at > now()
          RETURNING id, user_id, service, verifier_box, workspace_id`,
        [hash(state), startServices.filter((each) => appFor(each) === which)],
      );
      const row = rows[0];
      if (row === undefined) return notConnected("This start has ended, or was answered already.");
      const id = readText(row, "id");
      const service = readText(row, "service") as StartService;
      const name = serviceNames[service];
      const end = async (outcome: "failed" | "cancelled", message: string) => {
        await db.query("UPDATE integration_starts SET outcome = $2, message = $3 WHERE id = $1", [
          id,
          outcome,
          message,
        ]);
        return notConnected(message);
      };
      if (typeof error === "string" || typeof code !== "string" || code === "") {
        return end("cancelled", `${name} gave no access.`);
      }
      const made = await appOf(which);
      const callback = callbackOf(which);
      if (made === undefined || callback === null) {
        return end("failed", `This server's admin has set up no ${appNames[which]} app.`);
      }
      let tokens: Tokens;
      let login: string;
      try {
        const verifier = seal.open(row.verifier_box as Uint8Array, `start ${id}`);
        ({ tokens, account: login } = await exchange(service, made, code, callback, verifier));
      } catch (reason) {
        return end("failed", reason instanceof Error ? reason.message : String(reason));
      }
      const answer = random();
      const { rows: people } = await db.query(
        `UPDATE integration_starts SET tokens_box = $2, account = $3, answer_hash = $4 WHERE id = $1
         RETURNING (SELECT email FROM users WHERE id = integration_starts.user_id) AS email`,
        [id, seal.seal(writeSecret(tokens), `start ${id}`), login, hash(answer)],
      );
      const email = readTextOrNull(people[0], "email") ?? "";
      const host = new URL(options.publicUrl ?? "http://nether").host;
      const action = `/api/integrations/starts/${id}/answer`;
      const form = (choice: string, label: string) =>
        `<form method="post" action="${action}"><input type="hidden" name="answer" value="${answer}"><input type="hidden" name="choice" value="${choice}"><button type="submit">${label}</button></form>`;
      const whose = appNames[which];
      if (service === "slack-webhook") {
        const { rows: named } = await db.query("SELECT name FROM workspaces WHERE id = $1", [
          readTextOrNull(row, "workspace_id"),
        ]);
        const workspace = named[0] === undefined ? "" : readText(named[0], "name");
        return page(
          reply,
          200,
          `Post to ${login}?`,
          `<p>Post the notes changed in <strong>${escapeHtml(workspace)}</strong> on ${escapeHtml(host)} to <strong>${escapeHtml(login)}</strong>, in Slack workspace ${escapeHtml(tokens.team ?? "")}?</p>` +
            `<p>${escapeHtml(useOf[service])} If you did not just ask for this in Nether, cancel.</p>` +
            form("connect", "Add") +
            form("cancel", "Cancel"),
        );
      }
      return page(
        reply,
        200,
        `Connect ${name}?`,
        `<p>Connect ${whose} account <strong>${escapeHtml(login)}</strong>${tokens.web === undefined ? "" : ` at ${escapeHtml(tokens.web)}`} to <strong>${escapeHtml(email)}</strong> on ${escapeHtml(host)}${which === "google" ? `, for ${escapeHtml(name)}` : ""}?</p>` +
          `<p>${escapeHtml(useOf[service])} If you did not just ask for this in Nether, cancel.</p>` +
          form("connect", "Connect") +
          form("cancel", "Cancel"),
      );
    },
  );

  /** A start's connection, as its service makes it. */
  function connectionOf(
    service: StartService,
    id: string,
    made: App,
    account: string,
    web: string | undefined,
  ) {
    if (service === "slack") {
      return slackConnection({
        id,
        name: "",
        account,
        place: slackPlace,
        ...(web === undefined ? {} : { web }),
      });
    }
    if (isGoogle(service)) {
      return googleConnection({ id, name: "", service, account, place: googlePlace });
    }
    return githubConnection({
      id,
      name: "",
      token: "",
      account,
      ...(githubAt(made.url).server === undefined ? {} : { server: new URL(made.url) }),
    }).connection;
  }

  // The page's answer, a form of its own, read here alone.
  void app.register((scope, _options, ready) => {
    scope.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 4096 },
      (_request, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );
    scope.post<{ Params: { start: string }; Body: Record<string, string | undefined> }>(
      "/api/integrations/starts/:start/answer",
      {
        schema: {
          params: { type: "object", required: ["start"], properties: { start: uuidField } },
        },
      },
      async (request, reply) => {
        const id = request.params.start.toLowerCase();
        const { answer, choice } = request.body;
        const done = (title: string, message: string) =>
          page(reply, 200, title, `<p>${escapeHtml(message)}</p><p>Go back to Nether.</p>`);
        if (seal === undefined || typeof answer !== "string") {
          return page(
            reply,
            400,
            "Not connected",
            "<p>This answer is not one Nether asked for.</p>",
          );
        }
        // Taken once: the answer's hash goes as the outcome is set.
        const { rows } = await db.query(
          `UPDATE integration_starts SET answer_hash = NULL
            WHERE id = $1 AND answer_hash = $2 AND outcome IS NULL AND expires_at > now()
            RETURNING id, user_id, service, tokens_box, account, workspace_id`,
          [id, hash(answer)],
        );
        const row = rows[0];
        const tokens = row === undefined ? undefined : tokensOf(row);
        if (row === undefined || tokens === undefined) {
          return page(
            reply,
            400,
            "Not connected",
            "<p>This start has ended, or was answered already.</p>",
          );
        }
        const service = readText(row, "service") as StartService;
        const which = appFor(service) ?? "github";
        const made = await appOf(which);
        const name = serviceNames[service];
        if (choice !== "connect" || made === undefined) {
          await db.query(
            "UPDATE integration_starts SET outcome = 'cancelled', message = $2, tokens_box = NULL WHERE id = $1",
            [id, "You did not connect it."],
          );
          await revokeWith(service, tokens);
          return done(
            "Not connected",
            `Nothing was connected, and ${appNames[which]}'s token was revoked.`,
          );
        }
        const login = readText(row, "account");
        const user = readText(row, "user_id");
        if (service === "slack-webhook") {
          return addToSlack(
            request,
            reply,
            id,
            user,
            readTextOrNull(row, "workspace_id"),
            tokens,
            login,
          );
        }
        const connectionId = randomUUID();
        const connection: KeptConnection = connectionOf(
          service,
          connectionId,
          made,
          login,
          tokens.web,
        );
        const secret = secretOf(tokens);
        await db.transaction(async (tx: Queryable) => {
          await tx.query(
            `INSERT INTO integration_connections
               (id, user_id, service, name, account, address, web, origins, secret_box)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              connectionId,
              user,
              service,
              connection.name,
              connection.account,
              connection.address,
              connection.web,
              [...connection.origins],
              seal.seal(writeSecret(secret), connectionId),
            ],
          );
          await tx.query(
            `UPDATE integration_starts SET outcome = 'connected', connection_id = $2, tokens_box = NULL
              WHERE id = $1`,
            [id, connectionId],
          );
          await events.emit(
            tx,
            {
              action: "integration.connected",
              actor: accountActor(user),
              target: { type: "connection", id: connectionId, name: connection.name },
              details: { service, account: login, through: "app" },
            },
            originOf(request),
          );
        });
        return done("Connected", `${name} account ${login} is connected.`);
      },
    );
    ready();
  });

  /**
   * Add to Slack, answered Add: a webhook of Slack's format, to the channel
   * Slack's address posts to, for every note of the workspace, made by the
   * person if they still manage its webhooks and it has room for one more.
   * The app's token goes unused and unkept, as revoking it may remove the
   * app, and with it the channel's address.
   */
  async function addToSlack(
    request: FastifyRequest,
    reply: FastifyReply,
    start: string,
    user: string,
    workspace: string | null,
    tokens: Tokens,
    channel: string,
  ): Promise<FastifyReply> {
    const said = (title: string, message: string) =>
      page(reply, 200, title, `<p>${escapeHtml(message)}</p><p>Go back to Nether.</p>`);
    const webhook = randomUUID();
    const made = await db.transaction(async (tx: Queryable) => {
      const managed =
        workspace === null ? undefined : await webhookManager(tx, permissionsOf(), user, workspace);
      if (typeof managed !== "string" || tokens.webhook === undefined) {
        return "You no longer manage this workspace's webhooks.";
      }
      const kept = await insertWebhook(tx, {
        id: webhook,
        workspace: managed,
        maker: user,
        url: tokens.webhook,
        secret: newSecret(),
        events: eventTypes,
        format: "slack",
        folder: "",
      });
      if (!kept) return "This workspace has as many webhooks as it may.";
      await tx.query(
        `UPDATE integration_starts SET outcome = 'connected', connection_id = $2, tokens_box = NULL
          WHERE id = $1`,
        [start, webhook],
      );
      await events.emit(
        tx,
        {
          action: "webhook.created",
          actor: accountActor(user),
          workspace: managed,
          target: { type: "webhook", id: webhook },
          details: {
            to: new URL(tokens.webhook).origin,
            events: [...eventTypes],
            format: "slack",
            channel,
            through: "app",
          },
        },
        originOf(request),
      );
      return undefined;
    });
    if (made !== undefined) {
      await db.query(
        "UPDATE integration_starts SET outcome = 'failed', message = $2, tokens_box = NULL WHERE id = $1",
        [start, made],
      );
      await revokeWith("slack-webhook", tokens);
      return said("Not added", made);
    }
    return said("Added", `Notes changed there now post to ${channel}.`);
  }

  /** A refresh token's new tokens, at the app the connection was made through. */
  async function refreshAt(which: AppService, made: App, refresh: string): Promise<Tokens> {
    if (which === "github") {
      return tokenCall(made, { grant_type: "refresh_token", refresh_token: refresh });
    }
    if (which === "slack") {
      // A rotating token's refresh token is spent, and a new one given.
      return slackTokens(
        slackPlace,
        { id: made.clientId, secret: made.clientSecret },
        { grant_type: "refresh_token", refresh_token: refresh },
        googleFetch,
      );
    }
    const given = await googleTokens(
      googlePlace,
      { id: made.clientId, secret: made.clientSecret },
      refreshFields(refresh),
      googleFetch,
    );
    // Google keeps its refresh token, giving another only now and then.
    return {
      token: given.token,
      ...(given.refresh === undefined ? {} : { refresh: given.refresh }),
      ...(given.expires === undefined ? {} : { expires: given.expires }),
    };
  }

  return {
    startable,
    async fresh(connection, secret, force = false) {
      if (secret.refresh === undefined) return secret;
      if (!force && !needsRefresh(secret)) return secret;
      const which = appFor(connection.service);
      const made = which === undefined ? undefined : await appOf(which);
      if (which === undefined || made === undefined || seal === undefined) return secret;
      const id = connection.id;
      // Under a lock on the connection, read again: another node may have refreshed it.
      return db.lock(`integration-refresh ${id}`, async () => {
        const { rows } = await db.query(
          "SELECT secret_box FROM integration_connections WHERE id = $1",
          [id],
        );
        const box = rows[0]?.secret_box;
        const now = box instanceof Uint8Array ? readSecret(seal.open(box, id)) : secret;
        if (now.token !== secret.token) return now;
        if (now.refresh === undefined) return now;
        const tokens = await refreshAt(which, made, now.refresh);
        const next: ConnectionSecret = { ...now, ...tokens };
        await db.query("UPDATE integration_connections SET secret_box = $2 WHERE id = $1", [
          id,
          seal.seal(writeSecret(next), id),
        ]);
        return next;
      });
    },
    async revoke(service, secret) {
      await revokeWith(service, secret);
    },
  };
}
