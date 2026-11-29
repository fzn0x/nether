// OAuth with the admin's own apps (ADR 0090). An instance admin registers
// the organization's app at a service, GitHub so far, and gives the console
// its client's ID and secret, sealed with NETHER_SECRET_KEY, or pins them
// by the environment. A person connects through it: the server starts with
// a random state and a PKCE verifier, the service sends the browser back
// to the callback with a code, the server exchanges it and asks whom it
// reached, and the callback's page asks before anything is kept: "Connect
// GitHub account octocat to ada@example.org on nether.example.org?", since
// a service approves a returning person without a screen. Connect keeps the
// connection; Cancel, or ten minutes unanswered, revokes the token. Tokens
// that expire are refreshed under a lock on their connection, so two nodes
// never spend a refresh token that rotates, and revoked when removed.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type ConnectionSecret,
  githubConnection,
  githubHeaders,
  githubPlace,
  loginOf,
  readSecret,
  writeSecret,
} from "@nether/integrations";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { AppPin } from "./config.ts";
import { type Database, type Queryable, type Row, readText, readTextOrNull } from "./db.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";
import { fail, uuidField } from "./http.ts";
import { type PrivatePolicy, type Resolver, checkedFetch } from "./outbound.ts";
import { type Seal, SealedElsewhere, sealWith } from "./secrets.ts";
import { accountOf, signedIn } from "./sessions.ts";

/** The services the console sets an app for, as far as these parts build them. */
export const appServices = ["github"] as const;
export type AppService = (typeof appServices)[number];

export interface AppsOptions {
  /** Whether NETHER_INTEGRATIONS leaves integrations on. */
  readonly on: boolean;
  readonly privatePolicy: PrivatePolicy;
  readonly secretKey: Buffer | null;
  /** The address people reach the server at, which the callback is under. */
  readonly publicUrl: string | null;
  readonly pinned: { readonly github?: AppPin };
  readonly events: ServerEvents;
  readonly resolve?: Resolver;
}

/** How long a start may take, from the app's ask to the callback page's answer. */
export const startMinutes = 10;
/** How long before a token expires it is refreshed. */
const refreshAhead = 60_000;

/** An app, with its secret open. */
interface App {
  readonly service: AppService;
  readonly clientId: string;
  readonly clientSecret: string;
  /** As `https://github.com`, or an Enterprise Server's. */
  readonly url: string;
  readonly pinned: boolean;
}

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
const random = () => randomBytes(32).toString("base64url");

/** Tokens as a service gave them. */
interface Tokens {
  readonly token: string;
  readonly refresh?: string;
  readonly expires?: number;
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
  fresh(connection: string, secret: ConnectionSecret, force?: boolean): Promise<ConnectionSecret>;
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
        url: readText(row, "url") || "https://github.com",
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
      const secret = readSecret(seal.open(row.tokens_box, `start ${readText(row, "id")}`));
      return secret.token === undefined
        ? undefined
        : {
            token: secret.token,
            ...(secret.refresh === undefined ? {} : { refresh: secret.refresh }),
            ...(secret.expires === undefined ? {} : { expires: secret.expires }),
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
      const gitHub = readText(row, "service") === "github" ? await appOf("github") : undefined;
      if (tokens !== undefined && gitHub !== undefined) await revokeAt(gitHub, tokens.token);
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
          url: pin?.url ?? (row === undefined ? "https://github.com" : readText(row, "url")),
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
        return fail(
          reply,
          409,
          "The environment sets this app: change NETHER_GITHUB_CLIENT_ID and NETHER_GITHUB_CLIENT_SECRET.",
        );
      }
      if (seal === undefined) {
        return fail(
          reply,
          409,
          "This server keeps no secrets: its admin sets NETHER_SECRET_KEY first.",
        );
      }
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
        url.protocol === "https:" || (url.protocol === "http:" && options.privatePolicy !== false);
      if (!scheme || url.pathname.replace(/\/+$/, "") !== "" || url.search !== "") {
        return fail(
          reply,
          400,
          "GitHub's address is https://github.com, or an Enterprise Server's.",
        );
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
            url.origin,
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
              to: { clientId, url: url.origin },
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
          properties: { service: { type: "string", enum: [...appServices] } },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      const service = request.params.service as AppService;
      if (!options.on) return fail(reply, 403, "This server's admin has turned integrations off.");
      const callback = callbackOf(service);
      const gitHub = await appOf(service);
      if (seal === undefined || callback === null || gitHub === undefined) {
        return fail(reply, 409, "This server's admin has set up no GitHub app.");
      }
      await expire();
      const id = randomUUID();
      const state = random();
      const verifier = random();
      await db.query(
        `INSERT INTO integration_starts (id, user_id, service, state_hash, verifier_box, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + $6::integer * interval '1 minute')`,
        [id, me.id, service, hash(state), seal.seal(verifier, `start ${id}`), startMinutes],
      );
      const address = new URL(githubAt(gitHub.url).authorize);
      address.searchParams.set("client_id", gitHub.clientId);
      address.searchParams.set("redirect_uri", callback);
      address.searchParams.set("scope", "repo");
      address.searchParams.set("state", state);
      address.searchParams.set(
        "code_challenge",
        createHash("sha256").update(verifier).digest("base64url"),
      );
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
      const service = request.params.service as AppService;
      const { state, code, error } = request.query;
      const notConnected = (message: string) =>
        page(reply, 400, "Not connected", `<p>${escapeHtml(message)}</p><p>Go back to Nether.</p>`);
      if (seal === undefined || typeof state !== "string" || state === "") {
        return notConnected("This address was not opened by Nether.");
      }
      // The start is taken by its state, once.
      const { rows } = await db.query(
        `UPDATE integration_starts SET state_hash = state_hash || '.taken'
          WHERE state_hash = $1 AND service = $2 AND outcome IS NULL AND expires_at > now()
          RETURNING id, user_id, verifier_box`,
        [hash(state), service],
      );
      const row = rows[0];
      if (row === undefined) return notConnected("This start has ended, or was answered already.");
      const id = readText(row, "id");
      const end = async (outcome: "failed" | "cancelled", message: string) => {
        await db.query("UPDATE integration_starts SET outcome = $2, message = $3 WHERE id = $1", [
          id,
          outcome,
          message,
        ]);
        return notConnected(message);
      };
      if (typeof error === "string" || typeof code !== "string" || code === "") {
        return end("cancelled", "GitHub gave no access.");
      }
      const gitHub = await appOf(service);
      const callback = callbackOf(service);
      if (gitHub === undefined || callback === null) {
        return end("failed", "This server's admin has set up no GitHub app.");
      }
      let tokens: Tokens;
      let login: string;
      try {
        const verifier = seal.open(row.verifier_box as Uint8Array, `start ${id}`);
        tokens = await tokenCall(gitHub, { code, redirect_uri: callback, code_verifier: verifier });
        login = await whoIs(gitHub, tokens.token);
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
      return page(
        reply,
        200,
        "Connect GitHub?",
        `<p>Connect GitHub account <strong>${escapeHtml(login)}</strong> to <strong>${escapeHtml(email)}</strong> on ${escapeHtml(host)}?</p>` +
          "<p>Nether reads issues and pull requests with it, for you alone. If you did not just ask for this in Nether, cancel.</p>" +
          form("connect", "Connect") +
          form("cancel", "Cancel"),
      );
    },
  );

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
            RETURNING id, user_id, service, tokens_box, account`,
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
        const gitHub = await appOf("github");
        if (choice !== "connect" || gitHub === undefined) {
          await db.query(
            "UPDATE integration_starts SET outcome = 'cancelled', message = $2, tokens_box = NULL WHERE id = $1",
            [id, "You did not connect it."],
          );
          if (gitHub !== undefined) await revokeAt(gitHub, tokens.token);
          return done("Not connected", "Nothing was connected, and GitHub's token was revoked.");
        }
        const login = readText(row, "account");
        const user = readText(row, "user_id");
        const connectionId = randomUUID();
        const { connection } = githubConnection({
          id: connectionId,
          name: "",
          token: tokens.token,
          account: login,
          ...(githubAt(gitHub.url).server === undefined ? {} : { server: new URL(gitHub.url) }),
        });
        const secret: ConnectionSecret = { ...tokens };
        await db.transaction(async (tx: Queryable) => {
          await tx.query(
            `INSERT INTO integration_connections
               (id, user_id, service, name, account, address, web, origins, secret_box)
             VALUES ($1, $2, 'github', $3, $4, $5, $6, $7, $8)`,
            [
              connectionId,
              user,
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
              details: { service: "github", account: login, through: "app" },
            },
            originOf(request),
          );
        });
        return done("Connected", `GitHub account ${login} is connected.`);
      },
    );
    ready();
  });

  return {
    startable,
    async fresh(connection, secret, force = false) {
      if (secret.refresh === undefined) return secret;
      if (!force && (secret.expires === undefined || secret.expires - refreshAhead > Date.now())) {
        return secret;
      }
      const gitHub = await appOf("github");
      if (gitHub === undefined || seal === undefined) return secret;
      // Under a lock on the connection, read again: another node may have refreshed it.
      return db.lock(`integration-refresh ${connection}`, async () => {
        const { rows } = await db.query(
          "SELECT secret_box FROM integration_connections WHERE id = $1",
          [connection],
        );
        const box = rows[0]?.secret_box;
        const now = box instanceof Uint8Array ? readSecret(seal.open(box, connection)) : secret;
        if (now.token !== secret.token) return now;
        if (now.refresh === undefined) return now;
        const tokens = await tokenCall(gitHub, {
          grant_type: "refresh_token",
          refresh_token: now.refresh,
        });
        const next: ConnectionSecret = { ...now, ...tokens };
        await db.query("UPDATE integration_connections SET secret_box = $2 WHERE id = $1", [
          connection,
          seal.seal(writeSecret(next), connection),
        ]);
        return next;
      });
    },
    async revoke(service, secret) {
      if (service !== "github" || secret.token === undefined) return;
      const gitHub = await appOf("github");
      if (gitHub !== undefined) await revokeAt(gitHub, secret.token);
    },
  };
}
