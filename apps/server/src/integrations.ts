// Connections kept on the server (ADR 0090): each account's own access to
// its accounts at other services, for the web app's integrations and the
// desktop app's in a vault of a workspace here. A connection's fields are
// kept in the open, its secret, a feed's whole address, a password or a
// token, sealed with NETHER_SECRET_KEY, bound to the connection's ID, and
// never given back. The relay sends a plugin's request with the secret, by
// the rules every request through the app keeps (@nether/integrations), to
// addresses checked as each request is sent: public ones, or those
// NETHER_INTEGRATIONS_PRIVATE allows, since what the relay reaches it reads
// back to a member. It logs nothing of what is sent or answered.
// NETHER_INTEGRATIONS=off keeps no connection here and relays nothing.
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import {
  type Answer,
  type CheckProblem,
  type ConnectionSecret,
  type KeptConnection,
  type PluginRequest,
  RequestRefused,
  answerLimit,
  caldavConnection,
  checkConnection,
  feedConnection,
  isOrigin,
  readAddress,
  readPluginRequest,
  readSecret,
  requestTime,
  sendRequest,
  writeSecret,
} from "@nether/integrations";
import type { FastifyInstance } from "fastify";
import { type Database, type Queryable, type Row, readText } from "./db.ts";
import type { AppTokens } from "./integrationApps.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";
import { fail, limitBy, uuidField } from "./http.ts";
import {
  type PrivatePolicy,
  type Resolver,
  checkedFetch,
  checkedHost,
  isPublicAddress,
  reachable,
} from "./outbound.ts";
import { type Seal, SealedElsewhere, sealWith } from "./secrets.ts";
import { type Account, accountOf, signedIn } from "./sessions.ts";

export interface IntegrationsOptions {
  /** Whether NETHER_INTEGRATIONS leaves them on. */
  readonly on: boolean;
  /** Which addresses that are not public connections may reach, from NETHER_INTEGRATIONS_PRIVATE. */
  readonly privatePolicy: PrivatePolicy;
  /** The key that seals connections' secrets; without one the server keeps none. */
  readonly secretKey: Buffer | null;
  readonly events: ServerEvents;
  /** What resolves services' hosts; the system's resolver unless a test gives another. */
  readonly resolve?: Resolver;
  /** The admin's apps' tokens: refreshed, revoked, and which services connect through one. */
  readonly apps?: AppTokens;
}

/** The most connections an account keeps here. */
export const maxConnections = 50;
/** The most origins a connection reaches, as on the desktop. */
export const maxOrigins = 20;
/** How many requests an account's plugins send through the relay in a minute. */
export const relayRate = 120;

const off = "This server's admin has turned integrations off: NETHER_INTEGRATIONS is off.";
const noKeys =
  "This server keeps no connections: its admin sets NETHER_SECRET_KEY first, since even a feed's address is a secret.";
const noConnection = "There is no such connection here.";
const sealedElsewhere =
  "This connection's secret was kept with a NETHER_SECRET_KEY this server no longer has: remove it and add it again.";

/** The services a connection may be added to here, as far as these parts of ADR 0090 build them. */
const addable = ["ics", "caldav"] as const;

interface NewConnection {
  readonly service: (typeof addable)[number];
  readonly name?: string;
  readonly address: string;
  readonly user?: string;
  readonly password?: string;
}

const connectionParams = {
  type: "object",
  required: ["connection"],
  properties: { connection: uuidField },
} as const;

const shortText = { type: "string", maxLength: 200 } as const;

/** Why an address does not read, as the server says it. */
const addressWords = {
  empty: "Type the address.",
  scheme:
    "An address starts with https://, or http:// on a network NETHER_INTEGRATIONS_PRIVATE allows.",
  host: "That is not an address.",
  credentials: "Leave the user name and password out of the address.",
} as const;

/** Why a connection did not check, as the server says it; the apps say it in their words. */
export function problemText(problem: CheckProblem): string {
  switch (problem.problem) {
    case "status":
      return `The service answered ${String(problem.status)}.`;
    case "notCalendar":
      return "That address gives no calendar in iCal format.";
    case "unauthorized":
      return "The server refused the user name or password.";
    case "unreachable":
      return `The service could not be reached: ${problem.message}`;
  }
}

/** A connection as its account sees it: never its secret. */
function shown(row: Row) {
  return {
    id: readText(row, "id"),
    service: readText(row, "service"),
    name: readText(row, "name"),
    account: readText(row, "account"),
    address: readText(row, "address"),
    web: readText(row, "web"),
    origins: Array.isArray(row.origins)
      ? (row.origins as unknown[]).filter((each): each is string => typeof each === "string")
      : [],
  };
}

/** A row as the rules of requests read it. */
function keptOf(row: Row): KeptConnection {
  const { service, ...rest } = shown(row);
  return { ...rest, service: service as KeptConnection["service"] };
}

/**
 * A fetch for the relay: each request's host resolved and checked as it is
 * sent, refused when it is not public and the admin allows it not, pinned
 * to the address checked, redirects given back for the rules to follow,
 * and an answer read to the relay's limit.
 */
export function relayFetch(policy: PrivatePolicy, resolve?: Resolver): typeof fetch {
  const options = {
    policy,
    allowedBy: "NETHER_INTEGRATIONS_PRIVATE",
    timeout: requestTime,
    limit: answerLimit,
    ...(resolve === undefined ? {} : { resolve }),
  };
  const checked = checkedFetch(options);
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
    // Refused for the address, in words that name its host alone: never a feed's secret path.
    const to = await checkedHost(host, options);
    if (typeof to === "string") throw new RequestRefused(to);
    if (url.protocol === "http:" && isPublicAddress(to.address)) {
      throw new RequestRefused(
        `${url.origin} is a public address, which the relay reaches over https:// alone.`,
      );
    }
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value;
    });
    return checked(url.href, {
      method: init?.method ?? "GET",
      headers,
      ...(typeof init?.body === "string" ? { body: init.body } : {}),
      signal: init?.signal ?? null,
    });
  };
}

/** Whether an address's host, when it is an address, is one the relay may reach; a name is checked as each request is sent. */
function addressReachable(url: URL, policy: PrivatePolicy): boolean {
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  return isIP(host) === 0 || reachable(policy, host);
}

export function registerIntegrations(
  app: FastifyInstance,
  db: Database,
  options: IntegrationsOptions,
): void {
  const account = signedIn(db);
  const seal: Seal | undefined =
    options.secretKey === null ? undefined : sealWith(options.secretKey);
  const http = options.privatePolicy !== false;
  const fetcher = relayFetch(options.privatePolicy, options.resolve);
  const { events } = options;

  async function owned(queryable: Queryable, me: Account, id: string): Promise<Row | undefined> {
    const { rows } = await queryable.query(
      `SELECT id, service, name, account, address, web, origins, secret_box
         FROM integration_connections WHERE id = $1 AND user_id = $2`,
      [id.toLowerCase(), me.id],
    );
    return rows[0];
  }

  /** A connection's secret, opened; a string says why it does not open. */
  function secretOf(row: Row): ConnectionSecret | string {
    if (seal === undefined) return sealedElsewhere;
    const box = row.secret_box;
    if (!(box instanceof Uint8Array)) return sealedElsewhere;
    try {
      return readSecret(seal.open(box, readText(row, "id")));
    } catch (error) {
      if (error instanceof SealedElsewhere) return sealedElsewhere;
      throw error;
    }
  }

  app.get("/api/integrations", { preHandler: account }, async (request) => {
    const me = accountOf(request);
    // Listed while integrations are off too, so that a person may remove them.
    const { rows } = await db.query(
      `SELECT id, service, name, account, address, web, origins FROM integration_connections
        WHERE user_id = $1 ORDER BY created_at, id`,
      [me.id],
    );
    return {
      on: options.on,
      keepsConnections: options.on && seal !== undefined,
      http,
      connections: rows.map(shown),
      // The services a person connects to through the admin's app here (ADR 0090).
      apps: (await options.apps?.startable()) ?? [],
    };
  });

  app.post<{ Body: NewConnection }>(
    "/api/integrations/connections",
    {
      schema: {
        body: {
          type: "object",
          required: ["service", "address"],
          additionalProperties: false,
          properties: {
            service: { type: "string", enum: [...addable] },
            name: shortText,
            address: { type: "string", maxLength: 2000 },
            user: shortText,
            password: { type: "string", maxLength: 2000 },
          },
        },
      },
      // Each one added is checked at the service: as often as a person adds them.
      preHandler: [
        account,
        limitBy(app, "add-connection", 20, "1 minute", (request) => accountOf(request).id),
      ],
    },
    async (request, reply) => {
      const me = accountOf(request);
      if (!options.on) return fail(reply, 403, off);
      if (seal === undefined) return fail(reply, 409, noKeys);
      const body = request.body;
      const read = readAddress(body.address, http);
      if (read.url === undefined) return fail(reply, 400, addressWords[read.problem]);
      if (!addressReachable(read.url, options.privatePolicy)) {
        return fail(
          reply,
          400,
          "This address is not a public one, and NETHER_INTEGRATIONS_PRIVATE allows no other.",
        );
      }
      const id = randomUUID();
      const name = body.name ?? "";
      const made =
        body.service === "caldav"
          ? caldavConnection({
              id,
              name,
              url: read.url,
              user: body.user ?? "",
              password: body.password ?? "",
            })
          : feedConnection({
              id,
              name,
              url: read.url,
              ...((body.user ?? "").trim() === ""
                ? {}
                : { user: body.user ?? "", password: body.password ?? "" }),
            });
      if (body.service === "caldav" && (made.secret.user ?? "") === "") {
        return fail(reply, 400, "A CalDAV account needs a user name and an app password.");
      }
      const problem = await checkConnection(made.connection, made.secret, fetcher, http);
      if (problem !== undefined) {
        return reply.code(422).send({
          statusCode: 422,
          error: "Unprocessable Entity",
          message: problemText(problem),
          problem,
        });
      }
      const { connection, secret } = made;
      const kept = await db.transaction(async (tx) => {
        // Counted under a lock on the account's row, so two at once cannot pass the most.
        await tx.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [me.id]);
        const { rows: counted } = await tx.query(
          "SELECT count(*) AS count FROM integration_connections WHERE user_id = $1",
          [me.id],
        );
        if (Number(counted[0]?.count ?? 0) >= maxConnections) return undefined;
        const { rows } = await tx.query(
          `INSERT INTO integration_connections
             (id, user_id, service, name, account, address, web, origins, secret_box)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, service, name, account, address, web, origins`,
          [
            id,
            me.id,
            connection.service,
            connection.name,
            connection.account,
            connection.address,
            connection.web,
            [...connection.origins],
            seal.seal(writeSecret(secret), id),
          ],
        );
        await events.emit(
          tx,
          {
            action: "integration.connected",
            actor: accountActor(me.id),
            target: { type: "connection", id, name: connection.name },
            details: {
              service: connection.service,
              account: connection.account === "" ? null : connection.account,
            },
          },
          originOf(request),
        );
        return rows[0];
      });
      if (kept === undefined) {
        return fail(
          reply,
          409,
          `An account keeps ${String(maxConnections)} connections here at most: remove one first.`,
        );
      }
      return reply.code(201).send(shown(kept));
    },
  );

  app.patch<{ Params: { connection: string }; Body: { readonly name: string } }>(
    "/api/integrations/connections/:connection",
    {
      schema: {
        params: connectionParams,
        body: {
          type: "object",
          required: ["name"],
          additionalProperties: false,
          properties: { name: { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" } },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      if (!options.on) return fail(reply, 403, off);
      const { rows } = await db.query(
        `UPDATE integration_connections SET name = $3 WHERE id = $1 AND user_id = $2
          RETURNING id, service, name, account, address, web, origins`,
        [request.params.connection.toLowerCase(), me.id, request.body.name.trim()],
      );
      const row = rows[0];
      return row === undefined ? fail(reply, 404, noConnection) : shown(row);
    },
  );

  // Removed while integrations are off too: a person may always take their secret away.
  app.delete<{ Params: { connection: string } }>(
    "/api/integrations/connections/:connection",
    { schema: { params: connectionParams }, preHandler: account },
    async (request, reply) => {
      const me = accountOf(request);
      let removedRow: Row | undefined;
      const removed = await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          `DELETE FROM integration_connections WHERE id = $1 AND user_id = $2
            RETURNING id, service, name, account, secret_box`,
          [request.params.connection.toLowerCase(), me.id],
        );
        const row = rows[0];
        if (row === undefined) return false;
        removedRow = row;
        const account = readText(row, "account");
        await events.emit(
          tx,
          {
            action: "integration.disconnected",
            actor: accountActor(me.id),
            target: { type: "connection", id: readText(row, "id"), name: readText(row, "name") },
            details: {
              service: readText(row, "service"),
              account: account === "" ? null : account,
            },
          },
          originOf(request),
        );
        return true;
      });
      if (!removed) return fail(reply, 404, noConnection);
      // A token an app gave is revoked at its service once it is gone here.
      const gone = removedRow === undefined ? undefined : secretOf(removedRow);
      if (removedRow !== undefined && gone !== undefined && typeof gone !== "string") {
        await options.apps?.revoke(readText(removedRow, "service"), gone);
      }
      return reply.code(204).send();
    },
  );

  // Another origin a CalDAV server named, as iCloud's other hosts, once the person allows it.
  app.post<{ Params: { connection: string }; Body: { readonly origin: string } }>(
    "/api/integrations/connections/:connection/origins",
    {
      schema: {
        params: connectionParams,
        body: {
          type: "object",
          required: ["origin"],
          additionalProperties: false,
          properties: { origin: { type: "string", maxLength: 300 } },
        },
      },
      preHandler: account,
    },
    async (request, reply) => {
      const me = accountOf(request);
      if (!options.on) return fail(reply, 403, off);
      const { origin } = request.body;
      if (!isOrigin(origin) || !(origin.startsWith("https:") || http)) {
        return fail(reply, 400, `${JSON.stringify(origin)} is not an origin the relay reaches.`);
      }
      const answer = await db.transaction(async (tx) => {
        const row = await owned(tx, me, request.params.connection);
        if (row === undefined) return 404 as const;
        if (readText(row, "service") !== "caldav") return 400 as const;
        const now = shown(row);
        if (now.origins.includes(origin)) return now;
        if (now.origins.length >= maxOrigins) return 409 as const;
        const { rows } = await tx.query(
          `UPDATE integration_connections SET origins = array_append(origins, $2) WHERE id = $1
            RETURNING id, service, name, account, address, web, origins`,
          [now.id, origin],
        );
        return shown(rows[0] ?? {});
      });
      if (answer === 404) return fail(reply, 404, noConnection);
      if (answer === 400) {
        return fail(reply, 400, "Only a CalDAV connection may reach another origin.");
      }
      if (answer === 409) {
        return fail(reply, 409, `A connection reaches ${String(maxOrigins)} origins at most.`);
      }
      return answer;
    },
  );

  // The relay: a plugin's request, sent with the connection's secret, and its answer.
  app.post<{ Params: { connection: string }; Body: Readonly<Record<string, unknown>> }>(
    "/api/integrations/connections/:connection/fetch",
    {
      schema: { params: connectionParams, body: { type: "object" } },
      // A body of 1 MB at most, as JSON's quoting may make longer.
      bodyLimit: 3 * 1024 * 1024,
      preHandler: [
        account,
        limitBy(
          app,
          "integrations-relay",
          relayRate,
          "1 minute",
          (request) => accountOf(request).id,
        ),
      ],
    },
    async (request, reply) => {
      const me = accountOf(request);
      if (!options.on) return fail(reply, 403, off);
      const row = await owned(db, me, request.params.connection);
      if (row === undefined) return fail(reply, 404, noConnection);
      const opened = secretOf(row);
      if (typeof opened === "string") return fail(reply, 409, opened);
      const made = { id: readText(row, "id"), service: readText(row, "service") };
      // A token an app gave, refreshed before it expires (ADR 0090).
      let secret: ConnectionSecret;
      try {
        secret = (await options.apps?.fresh(made, opened)) ?? opened;
      } catch (error) {
        return fail(reply, 502, error instanceof Error ? error.message : String(error));
      }
      let asked: PluginRequest;
      try {
        // The connection is the one the address names, whatever the body says.
        const value = { ...request.body, connection: readText(row, "id") };
        asked = readPluginRequest(value);
      } catch (error) {
        if (error instanceof RequestRefused) return fail(reply, 400, error.message);
        throw error;
      }
      const stopped = new AbortController();
      // The app gone, the request it asked for is stopped.
      reply.raw.on("close", () => {
        stopped.abort();
      });
      let answer: Answer;
      try {
        const send = (using: ConnectionSecret) =>
          sendRequest({
            connection: keptOf(row),
            secret: using,
            request: asked,
            fetch: fetcher,
            http,
            signal: stopped.signal,
          });
        answer = await send(secret);
        // Refused, a token that refreshes is refreshed once, and asked again.
        if (answer.status === 401 && secret.refresh !== undefined && options.apps !== undefined) {
          answer = await send(await options.apps.fresh(made, secret, true));
        }
      } catch (error) {
        if (error instanceof RequestRefused) return fail(reply, 502, error.message);
        throw error;
      }
      return reply.header("cache-control", "no-store").send(answer);
    },
  );
}
