import { hostname } from "node:os";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, serverVersion } from "../src/app.ts";
import { type Config, builtWebApp, readConfig } from "../src/config.ts";
import type { Database } from "../src/db.ts";
import { type EnterpriseModule, enterpriseFeatures, switchVariable } from "../src/enterprise.ts";
import { migrate } from "../src/migrations.ts";
import { testDatabase } from "./database.ts";

const database = { NETHER_DATABASE_URL: "postgres://nether@localhost:5432/nether" };
// The web app is left out, whether or not it was built here.
const quiet = { ...database, NETHER_LOG_LEVEL: "silent", NETHER_WEB_APP: "off" };
let app: FastifyInstance | undefined;
let db: Database | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  await db?.close();
  db = undefined;
});

async function start(
  config: Config,
  modules: readonly EnterpriseModule[] = [],
): Promise<FastifyInstance> {
  db ??= await testDatabase();
  await migrate(db);
  app = await buildApp(config, { db, enterpriseModules: modules });
  return app;
}

describe("readConfig", () => {
  it("defaults to localhost:3000, info logs, and no enterprise feature pinned but ha, off", () => {
    expect(readConfig(database)).toEqual({
      host: "127.0.0.1",
      port: 3000,
      logLevel: "info",
      databaseUrl: database.NETHER_DATABASE_URL,
      // The machine's own name, as a pod's is.
      nodeName: hostname(),
      drainSeconds: 5,
      redisUrl: null,
      trustProxy: false,
      webhookPrivate: false,
      ai: "on",
      aiPrivate: false,
      ssoPrivate: false,
      ldapPrivate: false,
      integrations: true,
      integrationsPrivate: false,
      integrationApps: {},
      ssoEnforce: true,
      secretKey: null,
      setupCode: null,
      mail: null,
      publicUrl: null,
      oidc: null,
      storage: { kind: "disk", path: "data/attachments" },
      storageShared: false,
      attachmentLimit: 100 * 1024 * 1024,
      historyDays: 30,
      backup: null,
      webApp: { dir: builtWebApp, named: false },
      enterprise: {
        sso: undefined,
        scim: undefined,
        audit: undefined,
        policies: undefined,
        permissions: undefined,
        admin: undefined,
        // The environment's alone: off unless it says on (ADR 0082).
        ha: false,
      },
      security: {},
    });
  });

  it("reads the address, the port, the log level and each switch", () => {
    const config = readConfig({
      ...database,
      NETHER_HOST: "0.0.0.0",
      NETHER_PORT: "0",
      NETHER_LOG_LEVEL: "WARN",
      NETHER_ENTERPRISE_SSO: "on",
      NETHER_ENTERPRISE_AUDIT: " TRUE ",
      NETHER_ENTERPRISE_HA: "off",
    });
    expect(config).toMatchObject({ host: "0.0.0.0", port: 0, logLevel: "warn" });
    // Set, a switch pins its feature; unset, it leaves it to the console (ADR 0079).
    expect(config.enterprise).toMatchObject({ sso: true, audit: true, ha: false, scim: undefined });
  });

  it.each([
    ["on", true],
    ["off", false],
    ["10.0.0.1", ["10.0.0.1"]],
    [" uniquelocal, 172.16.0.0/12 ,::1 ", ["uniquelocal", "172.16.0.0/12", "::1"]],
  ])("reads NETHER_TRUST_PROXY=%j", (value, trustProxy) => {
    expect(readConfig({ ...database, NETHER_TRUST_PROXY: value }).trustProxy).toEqual(trustProxy);
  });

  it.each([
    ["", false],
    ["on", true],
    [" 192.168.1.20, fd00::/8, loopback ", ["192.168.1.20", "fd00::/8", "loopback"]],
  ])("reads NETHER_WEBHOOK_PRIVATE=%j", (value, allowed) => {
    expect(readConfig({ ...database, NETHER_WEBHOOK_PRIVATE: value }).webhookPrivate).toEqual(
      allowed,
    );
  });

  it("reads whether connections are kept here, and where the relay may reach", () => {
    expect(readConfig({ ...database, NETHER_INTEGRATIONS: "off" }).integrations).toBe(false);
    expect(readConfig({ ...database, NETHER_INTEGRATIONS: " On " }).integrations).toBe(true);
    expect(
      readConfig({ ...database, NETHER_INTEGRATIONS_PRIVATE: "loopback, 10.0.0.0/8" })
        .integrationsPrivate,
    ).toEqual(["loopback", "10.0.0.0/8"]);
  });

  it("reads GitHub's app from the environment, its ID and secret together", () => {
    expect(
      readConfig({
        ...database,
        NETHER_GITHUB_CLIENT_ID: "Iv1.abc",
        NETHER_GITHUB_CLIENT_SECRET: "s3cret",
      }).integrationApps,
    ).toEqual({
      github: { clientId: "Iv1.abc", clientSecret: "s3cret", url: "https://github.com" },
    });
    expect(
      readConfig({
        ...database,
        NETHER_GITHUB_CLIENT_ID: "Iv1.abc",
        NETHER_GITHUB_CLIENT_SECRET: "s3cret",
        NETHER_GITHUB_URL: "https://github.example.org/",
      }).integrationApps.github?.url,
    ).toBe("https://github.example.org");
    for (const [env, message] of [
      [
        { NETHER_GITHUB_CLIENT_ID: "Iv1.abc" },
        "NETHER_GITHUB_CLIENT_SECRET is needed beside the other",
      ],
      [{ NETHER_GITHUB_URL: "https://github.com" }, "NETHER_GITHUB_URL is set without"],
      [
        {
          NETHER_GITHUB_CLIENT_ID: "a",
          NETHER_GITHUB_CLIENT_SECRET: "b",
          NETHER_GITHUB_URL: "http://github.example.org",
        },
        "NETHER_GITHUB_URL must be GitHub's address",
      ],
    ] as const) {
      expect(() => readConfig({ ...database, ...env }), message).toThrow(message);
    }
  });

  it("reads Google's app from the environment, its ID and secret together", () => {
    expect(
      readConfig({
        ...database,
        NETHER_GOOGLE_CLIENT_ID: "client-1",
        NETHER_GOOGLE_CLIENT_SECRET: "s3cret",
      }).integrationApps,
    ).toEqual({ google: { clientId: "client-1", clientSecret: "s3cret", url: "" } });
    expect(() => readConfig({ ...database, NETHER_GOOGLE_CLIENT_SECRET: "s3cret" })).toThrow(
      "NETHER_GOOGLE_CLIENT_ID is needed beside the other",
    );
  });

  it("reads Slack's app from the environment, its ID and secret together", () => {
    expect(
      readConfig({
        ...database,
        NETHER_SLACK_CLIENT_ID: "123.456",
        NETHER_SLACK_CLIENT_SECRET: "s3cret",
      }).integrationApps,
    ).toEqual({ slack: { clientId: "123.456", clientSecret: "s3cret", url: "" } });
    expect(() => readConfig({ ...database, NETHER_SLACK_CLIENT_ID: "123.456" })).toThrow(
      "NETHER_SLACK_CLIENT_SECRET is needed beside the other",
    );
  });

  it("reads the Redis or Valkey server the limits count in", () => {
    expect(readConfig({ ...database, NETHER_REDIS_URL: " redis://valkey:6379 " }).redisUrl).toBe(
      "redis://valkey:6379",
    );
    expect(
      readConfig({ ...database, NETHER_REDIS_URL: "rediss://:secret@cache.example.org:6380/2" })
        .redisUrl,
    ).toBe("rediss://:secret@cache.example.org:6380/2");
  });

  it("reads the SMTP server and the sender together", () => {
    const mail = {
      url: "smtps://nether:secret@mail.example.org:465",
      from: "Nether <nether@example.org>",
    };
    expect(
      readConfig({ ...database, NETHER_SMTP_URL: ` ${mail.url} `, NETHER_MAIL_FROM: mail.from })
        .mail,
    ).toEqual(mail);
    expect(
      readConfig({ ...database, NETHER_SMTP_URL: mail.url, NETHER_MAIL_FROM: "nether@example.org" })
        .mail?.from,
    ).toBe("nether@example.org");
  });

  it("reads where attachments are kept, and how large they may be", () => {
    expect(
      readConfig({
        ...database,
        NETHER_STORAGE_PATH: "/data/files",
        NETHER_ATTACHMENT_LIMIT: "25",
        NETHER_HISTORY_DAYS: "90",
      }),
    ).toMatchObject({
      storage: { kind: "disk", path: "/data/files" },
      attachmentLimit: 25 * 1024 * 1024,
      historyDays: 90,
    });
    expect(
      readConfig({
        ...database,
        NETHER_STORAGE: "S3",
        NETHER_S3_ENDPOINT: "http://minio:9000/",
        NETHER_S3_BUCKET: "nether",
        NETHER_S3_ACCESS_KEY: "access",
        NETHER_S3_SECRET_KEY: "secret",
      }).storage,
    ).toEqual({
      kind: "s3",
      endpoint: "http://minio:9000",
      bucket: "nether",
      region: "us-east-1",
      accessKey: "access",
      secretKey: "secret",
    });
  });

  it("reads the server's address and its OpenID Connect provider", () => {
    const oidc = {
      NETHER_PUBLIC_URL: "https://nether.example.org/",
      NETHER_OIDC_ISSUER: "https://login.example.org/realms/team",
      NETHER_OIDC_CLIENT_ID: "nether",
    };
    expect(readConfig({ ...database, ...oidc })).toMatchObject({
      publicUrl: "https://nether.example.org",
      oidc: {
        issuer: "https://login.example.org/realms/team",
        clientId: "nether",
        clientSecret: null,
        name: "single sign-on",
        signUp: false,
      },
    });
    expect(
      readConfig({
        ...database,
        ...oidc,
        NETHER_OIDC_CLIENT_SECRET: "secret",
        NETHER_OIDC_NAME: "Keycloak",
        NETHER_OIDC_SIGN_UP: "on",
      }).oidc,
    ).toMatchObject({ clientSecret: "secret", name: "Keycloak", signUp: true });
  });

  it.each([
    [{ NETHER_PORT: "80a" }, 'NETHER_PORT must be a port number from 0 to 65535, not "80a"'],
    [{ NETHER_PORT: "65536" }, "NETHER_PORT must be a port number"],
    [{ NETHER_PORT: "-1" }, "NETHER_PORT must be a port number"],
    [{ NETHER_LOG_LEVEL: "loud" }, "NETHER_LOG_LEVEL must be one of fatal, error, warn, info"],
    [{ NETHER_ENTERPRISE_SCIM: "maybe" }, 'NETHER_ENTERPRISE_SCIM must be on or off, not "maybe"'],
    [
      { NETHER_DATABASE_URL: "" },
      "NETHER_DATABASE_URL must be set to the PostgreSQL database's address",
    ],
    [
      { NETHER_DATABASE_URL: "mysql://db/nether" },
      "NETHER_DATABASE_URL must be a postgres:// address",
    ],
    [
      { NETHER_TRUST_PROXY: "2" },
      'NETHER_TRUST_PROXY must be on, off, or the proxies\' addresses and ranges separated by commas, not "2"',
    ],
    [{ NETHER_TRUST_PROXY: "proxy.example.org" }, "NETHER_TRUST_PROXY must be on, off"],
    [{ NETHER_TRUST_PROXY: "10.0.0.0/33" }, "NETHER_TRUST_PROXY must be on, off"],
    [{ NETHER_TRUST_PROXY: "10.0.0.1," }, "NETHER_TRUST_PROXY must be on, off"],
    [{ NETHER_WEBHOOK_PRIVATE: "hooks.internal" }, "NETHER_WEBHOOK_PRIVATE must be on, off"],
    [{ NETHER_INTEGRATIONS: "maybe" }, 'NETHER_INTEGRATIONS must be on or off, not "maybe"'],
    [
      { NETHER_INTEGRATIONS_PRIVATE: "nextcloud.internal" },
      "NETHER_INTEGRATIONS_PRIVATE must be on, off",
    ],
    [
      { NETHER_REDIS_URL: "valkey:6379" },
      "NETHER_REDIS_URL must be a redis:// or rediss:// address, as redis://valkey:6379",
    ],
    [{ NETHER_MAIL_FROM: "nether@example.org" }, "NETHER_MAIL_FROM is set without NETHER_SMTP_URL"],
    [
      { NETHER_SMTP_URL: "http://mail.example.org", NETHER_MAIL_FROM: "nether@example.org" },
      "NETHER_SMTP_URL must be an smtp:// or smtps:// address",
    ],
    [{ NETHER_SMTP_URL: "smtp://mail.example.org" }, "NETHER_MAIL_FROM must be the address"],
    [
      { NETHER_PUBLIC_URL: "nether.example.org" },
      'NETHER_PUBLIC_URL must be an http:// or https:// address, not "nether.example.org"',
    ],
    [{ NETHER_PUBLIC_URL: "https://nether.example.org/?a=1" }, "NETHER_PUBLIC_URL must be an"],
    [{ NETHER_STORAGE: "floppy" }, 'NETHER_STORAGE must be disk or s3, not "floppy"'],
    [{ NETHER_STORAGE: "s3" }, "NETHER_S3_ENDPOINT must be set"],
    [
      { NETHER_STORAGE: "s3", NETHER_S3_ENDPOINT: "http://minio:9000" },
      "NETHER_S3_BUCKET must be set when NETHER_STORAGE is s3",
    ],
    [{ NETHER_ATTACHMENT_LIMIT: "0" }, "NETHER_ATTACHMENT_LIMIT must be a number of mebibytes"],
    [{ NETHER_HISTORY_DAYS: "0" }, "NETHER_HISTORY_DAYS must be a number of days"],
    [{ NETHER_HISTORY_DAYS: "a month" }, "NETHER_HISTORY_DAYS must be a number of days"],
    [
      { NETHER_OIDC_CLIENT_ID: "nether" },
      "NETHER_OIDC_CLIENT_ID is set without NETHER_OIDC_ISSUER",
    ],
    [
      {
        NETHER_OIDC_ISSUER: "https://login.example.org",
        NETHER_PUBLIC_URL: "https://n.example.org",
      },
      "NETHER_OIDC_CLIENT_ID must be set with NETHER_OIDC_ISSUER",
    ],
    [
      { NETHER_OIDC_ISSUER: "https://login.example.org", NETHER_OIDC_CLIENT_ID: "nether" },
      "NETHER_PUBLIC_URL must be set with NETHER_OIDC_ISSUER",
    ],
    [
      { NETHER_SMTP_URL: "smtp://mail.example.org", NETHER_MAIL_FROM: "Nether" },
      "NETHER_MAIL_FROM must be the address",
    ],
  ])("rejects %j", (env, message) => {
    expect(() => readConfig({ ...database, ...env })).toThrow(message);
  });

  it("names a switch for every enterprise feature", () => {
    expect(enterpriseFeatures.map(switchVariable)).toEqual([
      "NETHER_ENTERPRISE_SSO",
      "NETHER_ENTERPRISE_SCIM",
      "NETHER_ENTERPRISE_AUDIT",
      "NETHER_ENTERPRISE_POLICIES",
      "NETHER_ENTERPRISE_PERMISSIONS",
      "NETHER_ENTERPRISE_ADMIN",
      "NETHER_ENTERPRISE_HA",
    ]);
  });

  it("leaves single sign-on's enforcement to the console unless NETHER_SSO_ENFORCE pins it off", () => {
    expect(readConfig(database).ssoEnforce).toBe(true);
    expect(readConfig({ ...database, NETHER_SSO_ENFORCE: "on" }).ssoEnforce).toBe(true);
    expect(readConfig({ ...database, NETHER_SSO_ENFORCE: "off" }).ssoEnforce).toBe(false);
    expect(() => readConfig({ ...database, NETHER_SSO_ENFORCE: "sometimes" })).toThrow(
      'NETHER_SSO_ENFORCE must be on or off, not "sometimes"',
    );
  });
});

describe("GET /health", () => {
  it("answers with the version and every enterprise feature off", async () => {
    const server = await start(readConfig(quiet));
    const response = await server.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ok",
      version: serverVersion(),
      enterprise: {
        sso: false,
        scim: false,
        audit: false,
        policies: false,
        permissions: false,
        admin: false,
        ha: false,
      },
    });
  });

  it("answers no route it does not have", async () => {
    const server = await start(readConfig(quiet));
    expect((await server.inject({ method: "GET", url: "/" })).statusCode).toBe(404);
  });

  it("reads the web app's build, or none", () => {
    expect(readConfig({ ...database, NETHER_WEB_APP: "/srv/nether/web" }).webApp).toEqual({
      dir: "/srv/nether/web",
      named: true,
    });
    expect(readConfig({ ...database, NETHER_WEB_APP: "Off" }).webApp).toBeNull();
  });
});

describe("enterprise features", () => {
  it("refuse to start when one is on and this build has no module for it", async () => {
    await expect(start(readConfig({ ...quiet, NETHER_ENTERPRISE_AUDIT: "on" }))).rejects.toThrow(
      "NETHER_ENTERPRISE_AUDIT is on, but this build of Nether has no audit module",
    );
  });

  it("answer at a module's routes only while its switch is on", async () => {
    const audit: EnterpriseModule = {
      feature: "audit",
      plugin: (instance, { whenOn }) => {
        instance.get("/audit", { preHandler: whenOn }, () => ({ entries: [] }));
        return Promise.resolve();
      },
    };
    const off = await start(readConfig(quiet), [audit]);
    expect((await off.inject({ method: "GET", url: "/audit" })).statusCode).toBe(404);
    await off.close();

    const on = await start(readConfig({ ...quiet, NETHER_ENTERPRISE_AUDIT: "on" }), [audit]);
    expect((await on.inject({ method: "GET", url: "/audit" })).json()).toEqual({ entries: [] });
    expect((await on.inject({ method: "GET", url: "/health" })).json()).toMatchObject({
      enterprise: { audit: true, sso: false },
    });
  });
});
