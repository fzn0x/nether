import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import rateLimit from "@fastify/rate-limit";
import type { GooglePlace, SlackPlace } from "@nether/integrations";
import Fastify, { type FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { registerAi } from "./ai.ts";
import { registerApi } from "./api.ts";
import { registerAttachments } from "./attachments.ts";
import { purgeDeliveries, startWebhooks } from "./deliveries.ts";
import type { BlobStore } from "./blobs.ts";
import { registerCodes } from "./codes.ts";
import type { Config } from "./config.ts";
import type { Database } from "./db.ts";
import {
  type EnterpriseModule,
  EnterpriseSwitches,
  enterpriseFeatures,
  registerEnterprise,
  startModules,
} from "./enterprise.ts";
import { pinnedBesideOlderNodes, registerFeatures } from "./features.ts";
import { tooManyTries } from "./http.ts";
import { registerIntegrationApps } from "./integrationApps.ts";
import { registerIntegrations } from "./integrations.ts";
import { registerInvitations } from "./invitations.ts";
import { registerMembers } from "./members.ts";
import { purgeNotifications, registerNotifications } from "./notifications.ts";
import type { Mailer } from "./mail.ts";
import { registerOidc } from "./oidc.ts";
import { registerSessions } from "./sessions.ts";
import { SecuritySettings } from "./settings.ts";
import { AiEndpoints } from "./aiEndpoints.ts";
import { DataPolicies } from "./dataPolicies.ts";
import { Permissions } from "./places.ts";
import { registerSetup } from "./setup.ts";
import { signInGuards } from "./signIns.ts";
import { registerRelay } from "./relay.ts";
import { type ClusterBus, ProcessBus, shareDisconnects } from "./cluster.ts";
import { Readiness, registerReadiness } from "./health.ts";
import { ClusterJobs } from "./jobs.ts";
import { olderNodes, purgeNodes, registerNodes, startHeartbeat } from "./nodes.ts";
import { registerSync } from "./sync.ts";
import { registerLinks } from "./links.ts";
import { registerPublished } from "./published.ts";
import { registerSites } from "./sites.ts";
import { registerTokens } from "./tokens.ts";
import { registerUnits } from "./units.ts";
import { purgeVersions, registerVersions } from "./versions.ts";
import { backfillSearch, registerSearch } from "./search.ts";
import { registerExports } from "./exports.ts";
import { setSessionCookies, signInRoutes, wantsCookie } from "./cookies.ts";
import { backupIfDue, backupTarget, noBlobs } from "./backups.ts";
import type { Resolver } from "./outbound.ts";
import type { TxtResolver } from "./domains.ts";
import { registerWebApp } from "./web.ts";
import { registerWebhooks } from "./webhooks.ts";
import { registerWorkspaces } from "./workspaces.ts";
import { registerWrites } from "./writes.ts";
import { ServerEvents, fromServer } from "./events.ts";

/** The server's version, from its package.json (one folder up from src/ and dist/ alike). */
export function serverVersion(): string {
  const text = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  return (JSON.parse(text) as { version: string }).version;
}

const healthSchema = {
  response: {
    200: {
      type: "object",
      required: ["status", "version", "enterprise"],
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["ok"] },
        version: { type: "string" },
        // Null while the database does not answer: liveness checks nothing else.
        enterprise: {
          type: ["object", "null"],
          required: [...enterpriseFeatures],
          additionalProperties: false,
          properties: Object.fromEntries(
            enterpriseFeatures.map((feature) => [feature, { type: "boolean" }]),
          ),
        },
      },
    },
  },
} as const;

/** What the server runs with besides its configuration. */
export interface Services {
  readonly db: Database;
  /** The code first-run setup asks for, while the server has no account. */
  readonly setupCode?: string;
  /** What sends email, when the admin has named an SMTP server. */
  readonly mailer?: Mailer;
  /** Where attachments' bytes are kept; without it, the server takes none. */
  readonly blobs?: BlobStore;
  /**
   * Where the rate limits keep their counts, so they hold across restarts
   * and nodes (ADR 0054); without it, each node counts in its memory.
   */
  readonly redis?: Redis;
  /** The modules of the enterprise features this build includes, each off until switched on (ADR 0079). */
  readonly enterpriseModules?: readonly EnterpriseModule[];
  /**
   * Whether webhooks' worker runs every few seconds (ADR 0060), as it does
   * unless a test turns it off to run its rounds by hand.
   */
  readonly webhookWorker?: boolean;
  /** What resolves AI providers' hosts, for the relay's checks; the system's unless a test gives another. */
  readonly aiResolve?: Resolver;
  /** What resolves the hosts connections reach, for the relay's checks; the system's unless a test gives another. */
  readonly integrationsResolve?: Resolver;
  /** Where Google's OAuth and APIs are: Google's own, unless a test gives a fake's. */
  readonly googlePlace?: GooglePlace;
  /** Where Slack's OAuth and Web API are: Slack's own, unless a test gives a fake's. */
  readonly slackPlace?: SlackPlace;
  /**
   * What this node tells the server's other nodes, and hears from them
   * (ADR 0082): a test's, else the `ha` module's when its feature is on,
   * else a bus of this process alone.
   */
  readonly bus?: ClusterBus;
  /** What looks up sites' domains' TXT records (ADR 0077); the system's unless a test gives another. */
  readonly resolveTxt?: TxtResolver;
  /** Whether this node takes work, which draining ends (ADR 0082); its own unless the caller drains it. */
  readonly readiness?: Readiness;
}

/** Builds the server: its routes, and the modules of the enterprise features that are switched on. */
export async function buildApp(config: Config, services: Services): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    trustProxy: typeof config.trustProxy === "boolean" ? config.trustProxy : [...config.trustProxy],
  });
  // Limits apply only to the routes that ask for one, as signing in does.
  await app.register(rateLimit, {
    global: false,
    ...(services.redis === undefined ? {} : { redis: services.redis, nameSpace: "nether:limit:" }),
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: "Too Many Requests",
      message: tooManyTries(Math.ceil(context.ttl / 1000)),
    }),
  });
  const version = serverVersion();

  // Signing in from the web app: the session's token goes in a cookie the
  // page cannot read, not in the answer (ADR 0053).
  app.addHook("onSend", (request, reply, payload) => {
    if (
      request.method !== "POST" ||
      !signInRoutes.has(request.routeOptions.url ?? "") ||
      !wantsCookie(request) ||
      reply.statusCode >= 300 ||
      typeof payload !== "string"
    ) {
      return Promise.resolve(payload);
    }
    let body: unknown;
    try {
      body = JSON.parse(payload);
    } catch {
      return Promise.resolve(payload);
    }
    if (typeof body !== "object" || body === null) return Promise.resolve(payload);
    const { token, expiresAt, ...rest } = body as Record<string, unknown>;
    if (typeof token !== "string" || typeof expiresAt !== "string") return Promise.resolve(payload);
    setSessionCookies(reply, request, token, expiresAt);
    return Promise.resolve(JSON.stringify({ ...rest, expiresAt }));
  });

  // What the server tells of as it happens, which modules listen to (ADR 0081).
  const events = new ServerEvents();
  const modules = services.enterpriseModules ?? [];
  const switches = new EnterpriseSwitches(
    services.db,
    config.enterprise,
    modules.map((module) => module.feature),
  );
  // What a module whose feature is on does as the server starts, before any
  // route: the `ha` module's bus and Hocuspocus extension (ADR 0082).
  const started = await startModules(switches, modules, {
    db: services.db,
    config,
    log: app.log,
  });
  // Let go of once the documents are stored: hooks registered later close
  // first, sync's among them.
  app.addHook("onClose", async () => {
    for (const each of started) await each.close?.();
  });
  // Liveness: the process answers, whatever the database does (ADR 0082).
  app.get("/health", { schema: healthSchema }, async () => ({
    status: "ok",
    version,
    enterprise: await switches.all().catch(() => null),
  }));
  // Readiness: the database answers, and the node is not draining.
  registerReadiness(app, services.db, services.redis, services.readiness ?? new Readiness());
  // The data policies (ADR 0088), which hold while the `policies` feature is on.
  const dataPolicies = new DataPolicies(services.db, (db) => switches.on("policies", db));
  // Whether advanced permissions hold (ADR 0089): custom roles, read wherever access is decided.
  const permissions = new Permissions((db) => switches.on("permissions", db));
  // A feature older nodes do not enforce waits for them to be replaced (ADR 0089).
  const nodeVersions = { version, older: () => olderNodes(services.db, version) };
  registerFeatures(
    app,
    services.db,
    switches,
    events,
    (feature) => {
      if (feature === "policies") dataPolicies.switched();
    },
    nodeVersions,
  );
  // The sessions' lengths, the sign-in limits and email codes (ADR 0084):
  // the pinned ones written where every node and query reads them.
  const security = new SecuritySettings(services.db, config.security);
  await security.applyPins();
  // The approved AI endpoints, a lock while the `policies` feature is on (ADR 0086).
  const aiEndpoints = new AiEndpoints(services.db, config.aiEndpoints, () =>
    switches.on("policies"),
  );

  registerSetup(app, services.db, services.setupCode, events);
  registerSessions(app, services.db, security, aiEndpoints, events, dataPolicies, permissions);
  registerInvitations(app, services.db, events, permissions);
  registerWorkspaces(app, services.db, events, permissions);
  registerVersions(app, services.db, permissions);
  registerNotifications(app, services.db, services.mailer, permissions);
  registerSearch(app, services.db, permissions);
  // The apps tell of the exports they make, for audit logs (ADR 0081).
  registerExports(app, services.db, events);
  // This node among the server's nodes (ADR 0082).
  const node = { id: randomUUID(), name: config.nodeName, version };
  registerNodes(app, services.db, node);
  // Work that runs once across the nodes, claimed in the database.
  const jobs = new ClusterJobs(services.db, node.id, app.log);
  // Versions older than the admin keeps them, old notifications and
  // deliveries, and nodes gone without saying so: once an hour.
  const purge = async () => {
    // Each workspace's history as its data policy keeps it, if one holds (ADR 0088).
    const policies = await dataPolicies.all().catch(() => undefined);
    await purgeVersions(services.db, config.historyDays, policies).catch((error: unknown) => {
      app.log.error({ err: error }, "Could not delete the versions kept too long");
    });
    await purgeNotifications(services.db).catch((error: unknown) => {
      app.log.error({ err: error }, "Could not delete the notifications kept too long");
    });
    await purgeDeliveries(services.db).catch((error: unknown) => {
      app.log.error({ err: error }, "Could not delete the webhooks' old deliveries");
    });
    await purgeNodes(services.db).catch((error: unknown) => {
      app.log.error({ err: error }, "Could not forget the nodes gone");
    });
  };
  jobs.every("purge", 3_600_000, purge);
  let heartbeat: ReturnType<typeof startHeartbeat> | undefined;
  // Scheduled backups (ADR 0052): checked as the server starts, then every
  // ten minutes, one made when the last began longer ago than asked.
  const backup = config.backup;
  const backups =
    backup === null
      ? undefined
      : (() => {
          const target = backupTarget(backup);
          const check = () => {
            backupIfDue(services.db, services.blobs ?? noBlobs, target, backup).then(
              async (made) => {
                if (made === undefined) return;
                app.log.info(made, "Made a backup");
                // A backup holds every workspace: an export, by the server itself.
                await events.attempt(
                  services.db,
                  {
                    action: "backup.made",
                    actor: { kind: "system" },
                    target: { type: "backup", id: made.name, name: made.name },
                    details: { rows: made.rows, attachments: made.blobs },
                  },
                  fromServer,
                  app.log,
                );
              },
              (error: unknown) => {
                app.log.error({ err: error }, "Could not make a backup");
              },
            );
          };
          const timer = setInterval(check, 600_000);
          timer.unref();
          return { check, timer };
        })();
  app.addHook("onReady", async () => {
    backups?.check();
    jobs.start();
    heartbeat = startHeartbeat(services.db, node, {
      log: app.log,
      highlyAvailable: () => switches.on("ha"),
    });
    // Listed from the start.
    await heartbeat.beat().catch((error: unknown) => {
      app.log.error({ err: error }, "Could not write this node's heartbeat");
    });
    // A pin the Features page cannot refuse, said while older nodes run beside this one.
    const besideOlder = await pinnedBesideOlderNodes(switches, nodeVersions).catch(() => undefined);
    if (besideOlder !== undefined) app.log.warn(besideOlder);
    // What was stored before search was, indexed once (ADR 0050).
    const indexed = await backfillSearch(services.db);
    if (indexed > 0) app.log.info({ documents: indexed }, "Indexed the stored notes for search");
  });
  app.addHook("onClose", async () => {
    jobs.stop();
    if (backups !== undefined) clearInterval(backups.timer);
    await heartbeat?.stop();
  });
  if (services.blobs !== undefined) {
    registerAttachments(
      app,
      services.db,
      services.blobs,
      config.attachmentLimit,
      dataPolicies,
      permissions,
    );
  }
  // The relay's sockets come through the WebSocket plugin sync registers.
  const sync = await registerSync(app, services.db, events, dataPolicies, permissions, {
    extensions: started.flatMap((each) => each.syncExtensions ?? []),
    readsThrough: started.some((each) => each.readsThroughSync === true),
  });
  const bus =
    services.bus ?? started.find((each) => each.bus !== undefined)?.bus ?? new ProcessBus();
  const relay = registerRelay(app, services.db, bus, permissions);
  // An account's sockets, or a share-link visitor's, closed on every node,
  // so its apps connect again and are checked anew (ADR 0082).
  const sockets = shareDisconnects(
    bus,
    node.id,
    {
      disconnect(userId) {
        sync.disconnect(userId);
        relay.disconnect(userId);
      },
      *open() {
        yield* sync.sockets();
        yield* relay.sockets();
      },
    },
    app.log,
  );
  app.addHook("onClose", (_instance, done) => {
    sockets.stop();
    done();
  });
  const { disconnect } = sockets;
  registerMembers(app, services.db, disconnect, events, permissions);
  registerUnits(app, services.db, disconnect, sync, events, permissions);
  // Share links, which open a shared page to anyone with one (ADR 0071).
  registerLinks(app, services.db, {
    publicUrl: config.publicUrl,
    webApp: config.webApp !== null,
    disconnect,
    events,
    policies: dataPolicies,
    permissions,
  });
  // Published sites, drawn for anyone at /p/<name>/ (ADR 0076).
  // Their custom domains' requests, on any route, are theirs (ADR 0077).
  const published = registerPublished(app, services.db, {
    blobs: services.blobs,
    publicUrl: config.publicUrl,
    policies: dataPolicies,
    permissions,
  });
  registerSites(app, services.db, {
    publicUrl: config.publicUrl,
    changed: published.changed,
    resolveTxt: services.resolveTxt,
    events,
    policies: dataPolicies,
    permissions,
  });
  // The public API, for personal access tokens (ADR 0059).
  registerTokens(app, services.db, events);
  const api = registerApi(app, services.db, sync, events, dataPolicies, permissions);
  registerWrites(app, services.db, sync, api);
  // Webhooks, and the worker that sends their events (ADR 0060).
  registerWebhooks(app, services.db, config.webhookPrivate, api, events);
  if (services.webhookWorker !== false) {
    const webhooks = startWebhooks(services.db, {
      policy: config.webhookPrivate,
      ...(services.mailer === undefined ? {} : { mailer: services.mailer }),
      log: app.log,
      permissions,
      publicUrl: config.publicUrl,
    });
    // Its round ends before the database closes.
    app.addHook("onClose", () => webhooks.stop());
  }
  // AI for the web app, through this server (ADR 0070).
  registerAi(app, services.db, {
    mode: config.ai,
    privatePolicy: config.aiPrivate,
    secretKey: config.secretKey,
    endpoints: aiEndpoints,
    ...(services.aiResolve === undefined ? {} : { resolve: services.aiResolve }),
  });
  // Connections to other services kept here, and the relay their plugins' requests go through (ADR 0090).
  // The admin's own OAuth apps, and connecting through them (ADR 0090).
  const apps = registerIntegrationApps(app, services.db, {
    on: config.integrations,
    privatePolicy: config.integrationsPrivate,
    secretKey: config.secretKey,
    publicUrl: config.publicUrl,
    pinned: config.integrationApps,
    events,
    ...(services.googlePlace === undefined ? {} : { google: services.googlePlace }),
    ...(services.slackPlace === undefined ? {} : { slack: services.slackPlace }),
    permissions,
    ...(services.integrationsResolve === undefined
      ? {}
      : { resolve: services.integrationsResolve }),
  });
  registerIntegrations(app, services.db, {
    apps,
    on: config.integrations,
    privatePolicy: config.integrationsPrivate,
    secretKey: config.secretKey,
    events,
    ...(services.integrationsResolve === undefined
      ? {}
      : { resolve: services.integrationsResolve }),
  });
  if (services.mailer !== undefined) {
    registerCodes(app, services.db, services.mailer, security, events, config.publicUrl);
  }
  const { oidc, publicUrl } = config;
  if (oidc !== null && publicUrl !== null) {
    registerOidc(app, services.db, oidc, publicUrl, events, permissions);
  }
  // How the app may offer to sign in on this server.
  app.get("/api/sign-in-methods", async () => ({
    password: true,
    emailCode: services.mailer !== undefined && (await security.values()).emailCodes,
    oidc: oidc === null ? null : { name: oidc.name },
  }));
  await registerEnterprise(
    app,
    {
      db: services.db,
      config,
      disconnect,
      security,
      aiEndpoints,
      guards: signInGuards(services.db),
      every: jobs.every,
      events,
      dataPolicies,
      permissions,
    },
    switches,
    modules,
  );
  // The web app at `/`, with its own answer for paths the API does not have.
  await registerWebApp(app, config.webApp);
  return app;
}
