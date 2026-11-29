// The connections an account keeps on its server (ADR 0090), as the apps
// reach them with its session: listed, added, which the server checks at
// the service first, renamed, removed, let reach another origin, and the
// relay that sends a plugin's request with the secret, which never leaves
// the server. The web app has only these; the desktop app lists them for a
// vault of a workspace there, beside the device's.
import type { Answer, CheckProblem, KeptConnection, PluginRequest } from "@nether/integrations";
import { readKeptConnections } from "@nether/integrations";
import { t } from "./messages.ts";

/** What the server says of its connections, and the account's there. */
export interface ServerState {
  /** Whether NETHER_INTEGRATIONS leaves them on. */
  readonly on: boolean;
  /** Whether it keeps connections, which takes its NETHER_SECRET_KEY. */
  readonly keeps: boolean;
  /** Whether an address may be `http:`, where NETHER_INTEGRATIONS_PRIVATE allows some. */
  readonly http: boolean;
  readonly connections: readonly KeptConnection[];
  /** The services the account connects to through the admin's app there, as `github` (ADR 0090). */
  readonly apps: readonly string[];
}

/** How a start through the admin's app stands: waiting for the service, asking on its page, or done. */
export interface StartState {
  readonly status: "waiting" | "asking" | "connected" | "cancelled" | "failed" | "expired";
  readonly message?: string;
  /** The connection it made, once connected. */
  readonly connection?: string;
}

const startStatuses: readonly StartState["status"][] = [
  "waiting",
  "asking",
  "connected",
  "cancelled",
  "failed",
  "expired",
];

/** A connection as the person types it, for the server to check and keep. */
export interface ConnectionInput {
  readonly service: "ics" | "caldav";
  readonly name: string;
  readonly address: string;
  readonly user?: string;
  readonly password?: string;
}

/** A connection the server checked at its service and would not keep, with why. */
export class CheckFailed extends Error {
  override readonly name = "CheckFailed";
  readonly problem: CheckProblem;

  constructor(problem: CheckProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** A check's problem as the server gives it; none when it does not read. */
function problemOf(value: unknown): CheckProblem | undefined {
  const { problem, status, message } = record(value);
  if (problem === "status" && typeof status === "number") return { problem, status };
  if (problem === "notCalendar" || problem === "unauthorized") return { problem };
  if (problem === "unreachable" && typeof message === "string") return { problem, message };
  return undefined;
}

/** An answer of the relay, as it crosses to a plugin. */
function answerOf(value: unknown): Answer {
  const { status, headers, text, base64 } = record(value);
  if (typeof status !== "number") throw new Error(t("serverOddAnswer", { server: "" }));
  const kept: Record<string, string> = {};
  for (const [name, each] of Object.entries(record(headers))) {
    if (typeof each === "string") kept[name] = each;
  }
  return {
    status,
    headers: kept,
    ...(typeof text === "string" ? { text } : {}),
    ...(typeof base64 === "string" ? { base64 } : {}),
  };
}

export class ServerConnections {
  readonly #fetch: typeof fetch;
  /** The server, as `https://nether.example.org`. */
  readonly base: string;
  readonly #session: () => Promise<string>;

  /** `session` gives the account's token, or "" where a cookie stands for it, as in the web app. */
  constructor(fetcher: typeof fetch, base: string, session: () => Promise<string>) {
    this.#fetch = fetcher;
    this.base = base;
    this.#session = session;
  }

  /** The server's host, as the apps name it. */
  get host(): string {
    return new URL(this.base).host;
  }

  async #send(
    path: string,
    options: { readonly method?: string; readonly body?: unknown; readonly signal?: AbortSignal },
  ): Promise<{ readonly status: number; readonly answer: unknown }> {
    const token = await this.#session();
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${token}`,
    };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await this.#fetch(this.base + path, {
        method: options.method ?? (options.body === undefined ? "GET" : "POST"),
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(t("serverUnreachable", { server: this.base, reason }), { cause: error });
    }
    const answer: unknown =
      response.status === 204 ? undefined : await response.json().catch(() => undefined);
    return { status: response.status, answer };
  }

  /** A success's answer, or an error with the message the server gave. */
  async #call(
    path: string,
    options: {
      readonly method?: string;
      readonly body?: unknown;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const { status, answer } = await this.#send(path, options);
    if (status >= 200 && status < 300) return answer;
    const message = record(answer).message;
    throw new Error(
      typeof message === "string"
        ? message
        : t("serverAnswered", { server: this.base, status: String(status) }),
    );
  }

  async state(): Promise<ServerState> {
    const answer = record(await this.#call("/api/integrations"));
    return {
      on: answer.on === true,
      keeps: answer.keepsConnections === true,
      http: answer.http === true,
      connections: readKeptConnections(answer.connections),
      apps: Array.isArray(answer.apps)
        ? (answer.apps as unknown[]).filter((each): each is string => typeof each === "string")
        : [],
    };
  }

  /** Begins connecting through the admin's app: the address at the service to open, and the start to wait on. */
  async start(service: string): Promise<{ readonly id: string; readonly address: string }> {
    const answer = record(
      await this.#call(`/api/integrations/${encodeURIComponent(service)}/start`, {
        method: "POST",
      }),
    );
    if (typeof answer.id !== "string" || typeof answer.address !== "string") {
      throw new Error(t("serverOddAnswer", { server: this.base }));
    }
    return { id: answer.id, address: answer.address };
  }

  /** How a start stands. */
  async startState(id: string): Promise<StartState> {
    const answer = record(await this.#call(`/api/integrations/starts/${encodeURIComponent(id)}`));
    const status = startStatuses.find((each) => each === answer.status) ?? "failed";
    return {
      status,
      ...(typeof answer.message === "string" ? { message: answer.message } : {}),
      ...(typeof answer.connection === "string" ? { connection: answer.connection } : {}),
    };
  }

  /** Adds a connection, which the server checks first; a CheckFailed says why it would not keep it. */
  async add(input: ConnectionInput): Promise<KeptConnection> {
    const { status, answer } = await this.#send("/api/integrations/connections", { body: input });
    if (status === 201) {
      const [kept] = readKeptConnections([answer]);
      if (kept !== undefined) return kept;
    }
    const problem = problemOf(record(answer).problem);
    const message = record(answer).message;
    const said =
      typeof message === "string"
        ? message
        : t("serverAnswered", { server: this.base, status: String(status) });
    throw problem === undefined ? new Error(said) : new CheckFailed(problem, said);
  }

  async rename(id: string, name: string): Promise<void> {
    await this.#call(`/api/integrations/connections/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { name },
    });
  }

  async remove(id: string): Promise<void> {
    await this.#call(`/api/integrations/connections/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  /** Lets a CalDAV connection reach another origin its server named. */
  async allow(id: string, origin: string): Promise<void> {
    await this.#call(`/api/integrations/connections/${encodeURIComponent(id)}/origins`, {
      body: { origin },
    });
  }

  /** Sends a plugin's request through the relay, which adds the secret; rejects with why it would not. */
  async fetch(request: PluginRequest, signal: AbortSignal): Promise<Answer> {
    const { connection, ...asked } = request;
    return answerOf(
      await this.#call(`/api/integrations/connections/${encodeURIComponent(connection)}/fetch`, {
        body: asked,
        signal,
      }),
    );
  }
}
