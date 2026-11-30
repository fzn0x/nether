// A server for a test, on a database of its own, and its setup.
import type { EnterpriseModule } from "../src/enterprise.ts";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { Redis } from "ioredis";
import type { GooglePlace, SlackPlace } from "@nether/integrations";
import { buildApp } from "../src/app.ts";
import { connectRedis } from "../src/redis.ts";
import { readConfig } from "../src/config.ts";
import type { BlobStore } from "../src/blobs.ts";
import type { ClusterBus } from "../src/cluster.ts";
import type { Readiness } from "../src/health.ts";
import type { Database } from "../src/db.ts";
import type { TxtResolver } from "../src/domains.ts";
import type { Mailer, Message } from "../src/mail.ts";
import { migrate } from "../src/migrations.ts";
import type { Resolver } from "../src/outbound.ts";
import { newSetupCode } from "../src/setup.ts";
import { testDatabase } from "./database.ts";

export interface TestServer {
  readonly server: FastifyInstance;
  readonly db: Database;
  readonly setupCode: string;
  close(): Promise<void>;
}

const baseEnv = {
  NETHER_DATABASE_URL: "postgres://nether@localhost:5432/nether",
  NETHER_LOG_LEVEL: "silent",
  // The API alone, whether or not the web app was built here.
  NETHER_WEB_APP: "off",
};

/** A mailer that keeps what it is sent, for a test to read in order. */
export class TestMailer implements Mailer {
  readonly sent: Message[] = [];
  private readonly unread: Message[] = [];
  private readonly waiting: ((message: Message) => void)[] = [];

  send(message: Message): Promise<void> {
    this.sent.push(message);
    const waiter = this.waiting.shift();
    if (waiter === undefined) this.unread.push(message);
    else waiter(message);
    return Promise.resolve();
  }

  /** The next message not yet read, when it is sent. */
  next(): Promise<Message> {
    const message = this.unread.shift();
    if (message !== undefined) return Promise.resolve(message);
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  close(): void {
    // Nothing to close.
  }
}

/**
 * With NETHER_TEST_REDIS_URL set, as in CI, the rate limits of every test
 * server count in that Redis or Valkey, each server's keys under a prefix
 * of their own; `shared` gives several servers one prefix, as nodes of one
 * deployment.
 */
export const testRedisUrl = process.env.NETHER_TEST_REDIS_URL ?? "";

export function testRedis(shared?: string): Promise<Redis> | undefined {
  if (testRedisUrl === "") return undefined;
  return connectRedis(testRedisUrl, { keyPrefix: `test:${shared ?? randomUUID()}:` });
}

/** Starts a server, configured by `env` beside what every test server has. */
export async function startServer(
  options: {
    mailer?: Mailer;
    env?: Record<string, string>;
    blobs?: BlobStore;
    redis?: Redis;
    webhookWorker?: boolean;
    aiResolve?: Resolver;
    integrationsResolve?: Resolver;
    /** Where the server reaches Google: a fake's. */
    googlePlace?: GooglePlace;
    /** Where the server reaches Slack: a fake's. */
    slackPlace?: SlackPlace;
    resolveTxt?: TxtResolver;
    enterpriseModules?: readonly EnterpriseModule[];
    /** What the server queries instead of the test's database, as one that delays answers. */
    wrapDb?: (db: Database) => Database;
    /** What the server's nodes tell each other, shared by the nodes a test starts. */
    bus?: ClusterBus;
    /** Whether the server takes work, which a test drains. */
    readiness?: Readiness;
    /** A server already started, which this one is another node of: its database, set up already. */
    nodeOf?: TestServer;
  } = {},
): Promise<TestServer> {
  const db = options.nodeOf?.db ?? (await testDatabase());
  if (options.nodeOf === undefined) await migrate(db);
  const setupCode = options.nodeOf?.setupCode ?? newSetupCode();
  const config = readConfig({ ...baseEnv, ...options.env });
  const redis = options.redis ?? (await testRedis());
  const server = await buildApp(config, {
    db: options.wrapDb === undefined ? db : options.wrapDb(db),
    setupCode,
    ...(options.mailer === undefined ? {} : { mailer: options.mailer }),
    ...(options.blobs === undefined ? {} : { blobs: options.blobs }),
    ...(redis === undefined ? {} : { redis }),
    ...(options.webhookWorker === undefined ? {} : { webhookWorker: options.webhookWorker }),
    ...(options.aiResolve === undefined ? {} : { aiResolve: options.aiResolve }),
    ...(options.integrationsResolve === undefined
      ? {}
      : { integrationsResolve: options.integrationsResolve }),
    ...(options.googlePlace === undefined ? {} : { googlePlace: options.googlePlace }),
    ...(options.slackPlace === undefined ? {} : { slackPlace: options.slackPlace }),
    ...(options.resolveTxt === undefined ? {} : { resolveTxt: options.resolveTxt }),
    ...(options.bus === undefined ? {} : { bus: options.bus }),
    ...(options.readiness === undefined ? {} : { readiness: options.readiness }),
    ...(options.enterpriseModules === undefined
      ? {}
      : { enterpriseModules: options.enterpriseModules }),
  });
  return {
    server,
    db,
    setupCode,
    async close() {
      await server.close();
      // A client the test gave is the test's to close.
      if (options.redis === undefined) await redis?.quit();
      // Another node's database is the first node's to close.
      if (options.nodeOf === undefined) await db.close();
    },
  };
}

export const admin = {
  name: "Ada",
  email: "Ada@Example.org",
  password: "a long password",
  workspace: "Team",
} as const;

/** The admin's session and first workspace, as setup makes them. */
export interface SetUp {
  readonly token: string;
  readonly userId: string;
  readonly workspaceId: string;
}

export async function setUp({ server, setupCode }: TestServer): Promise<SetUp> {
  const response = await server.inject({
    method: "POST",
    url: "/api/setup",
    payload: { ...admin, code: setupCode },
  });
  if (response.statusCode !== 201) throw new Error(`Setup failed: ${response.body}`);
  const body = response.json<{ token: string; user: { id: string }; workspace: { id: string } }>();
  return { token: body.token, userId: body.user.id, workspaceId: body.workspace.id };
}

/** The header that sends a session's token. */
export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

/** Signs in, and gives the response. */
export function signIn(
  server: FastifyInstance,
  email: string,
  password: string,
  client = "test",
): Promise<LightMyRequestResponse> {
  return server.inject({
    method: "POST",
    url: "/api/sessions",
    headers: { "user-agent": client },
    payload: { email, password },
  });
}

/**
 * A database that, once armed, holds the first transaction whose first
 * statement `holds` picks, until released: rolled back before it changes
 * anything, and run again after. The request it is in waits there.
 */
export function holding(holds: (text: string) => boolean) {
  const stop = new Error("Held");
  const held = Promise.withResolvers<undefined>();
  const released = Promise.withResolvers<undefined>();
  const gate = {
    armed: false,
    held: held.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
  const wrap = (database: Database): Database => ({
    ...database,
    transaction: async (work) => {
      try {
        return await database.transaction((tx) =>
          work({
            query: (text, params) => {
              if (gate.armed && holds(text)) {
                gate.armed = false;
                throw stop;
              }
              return tx.query(text, params);
            },
          }),
        );
      } catch (error) {
        if (error !== stop) throw error;
        held.resolve(undefined);
        await released.promise;
        return database.transaction(work);
      }
    },
  });
  return { gate, wrap };
}

/** What a request has come to after a moment: its answer's status, or none yet. */
export async function soon(
  request: PromiseLike<{ statusCode: number }>,
): Promise<number | "waiting"> {
  const moment = new Promise<"waiting">((resolve) => {
    setTimeout(() => {
      resolve("waiting");
    }, 300);
  });
  return Promise.race([Promise.resolve(request).then((answer) => answer.statusCode), moment]);
}
