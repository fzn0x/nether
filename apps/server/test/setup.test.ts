// The database's schema brought up to date as the server starts, passwords
// kept as argon2id hashes, and first-run setup: the admin and the first
// workspace, made once, for whoever has the code the server logged.
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { readConfig } from "../src/config.ts";
import type { Database } from "../src/db.ts";
import { NewerDatabase, migrate, migrations, schemaVersion } from "../src/migrations.ts";
import { hashPassword, verifyPassword } from "../src/passwords.ts";
import { newSetupCode, setupNeeded } from "../src/setup.ts";
import { testDatabase } from "./database.ts";

const config = readConfig({
  NETHER_DATABASE_URL: "postgres://nether@localhost:5432/nether",
  NETHER_LOG_LEVEL: "silent",
});
const opened: Database[] = [];
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const db of opened.splice(0)) await db.close();
});

async function database(): Promise<Database> {
  const db = await testDatabase();
  opened.push(db);
  return db;
}

describe("migrate", () => {
  it("brings a new database to the schema once, and records each migration", async () => {
    const db = await database();
    expect(await migrate(db)).toEqual({ from: 0, to: schemaVersion });
    expect(await migrate(db)).toEqual({ from: schemaVersion, to: schemaVersion });
    const { rows } = await db.query("SELECT version FROM schema_migrations ORDER BY version");
    expect(rows.map((row) => row.version)).toEqual(migrations.map((item) => item.version));
    const tables = await db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name",
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "ai_defaults",
      "ai_providers",
      "api_tokens",
      "attachments",
      "audit_destinations",
      "audit_events",
      "backup_state",
      "cluster_jobs",
      "cluster_nodes",
      "custom_roles",
      "directories",
      "directory_accounts",
      "directory_domains",
      "document_versions",
      "documents",
      "encrypted_updates",
      "group_members",
      "group_offers",
      "group_workspaces",
      "groups",
      "identities",
      "instance_settings",
      "integration_apps",
      "integration_connections",
      "integration_starts",
      "invitations",
      "link_visits",
      "memberships",
      "note_search",
      "note_units",
      "notifications",
      "oidc_flows",
      "schema_migrations",
      "search_backfill",
      "sessions",
      "share_links",
      "sign_in_codes",
      "site_files",
      "sites",
      "sso_domains",
      "sso_flows",
      "sso_kept",
      "sso_providers",
      "unit_grants",
      "unit_group_grants",
      "units",
      "user_keys",
      "users",
      "webhook_changes",
      "webhook_deliveries",
      "webhooks",
      "workspace_keys",
      "workspace_policies",
      "workspace_sharing",
      "workspaces",
    ]);
  });

  it("keeps how each session and token began, and which providers are required", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND (column_name IN ('method', 'provider') OR (table_name = 'sso_providers' AND column_name = 'required'))
        ORDER BY table_name, column_name`,
    );
    expect(rows).toEqual([
      { table_name: "api_tokens", column_name: "method", data_type: "text", is_nullable: "YES" },
      { table_name: "api_tokens", column_name: "provider", data_type: "text", is_nullable: "YES" },
      { table_name: "sessions", column_name: "method", data_type: "text", is_nullable: "YES" },
      { table_name: "sessions", column_name: "provider", data_type: "text", is_nullable: "YES" },
      {
        table_name: "sso_providers",
        column_name: "required",
        data_type: "boolean",
        is_nullable: "NO",
      },
    ]);
  });

  it("keeps when an account was deactivated, and a membership's own role beside its groups'", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND ((table_name = 'users' AND column_name = 'deactivated_at')
            OR (table_name = 'memberships' AND column_name = 'own_role'))
        ORDER BY table_name, column_name`,
    );
    expect(rows).toEqual([
      { table_name: "memberships", column_name: "own_role", data_type: "text", is_nullable: "YES" },
      {
        table_name: "users",
        column_name: "deactivated_at",
        data_type: "timestamp with time zone",
        is_nullable: "YES",
      },
    ]);
    // A row made as before keeps an empty own role, and no other value is taken.
    const user = "00000000-0000-4000-8000-000000000001";
    const workspace = "00000000-0000-4000-8000-000000000002";
    await db.query("INSERT INTO users (id, email, email_key, name) VALUES ($1, $2, $2, 'A')", [
      user,
      "a@example.org",
    ]);
    await db.query("INSERT INTO workspaces (id, name) VALUES ($1, 'W')", [workspace]);
    await db.query(
      "INSERT INTO memberships (workspace_id, user_id, role) VALUES ($1, $2, 'member')",
      [workspace, user],
    );
    expect((await db.query("SELECT own_role FROM memberships")).rows).toEqual([{ own_role: null }]);
    await expect(db.query("UPDATE memberships SET own_role = 'viewer'")).rejects.toThrow();
    // A group gives no guest.
    await db.query("INSERT INTO groups (id, name) VALUES ($1, 'Staff')", [user]);
    await expect(
      db.query(
        "INSERT INTO group_workspaces (group_id, workspace_id, role) VALUES ($1, $2, 'guest')",
        [user, workspace],
      ),
    ).rejects.toThrow();
  });

  it("keeps an account's connections to services, each secret sealed, of the services it knows", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'integration_connections'
        ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: "account", data_type: "text", is_nullable: "NO" },
      { column_name: "address", data_type: "text", is_nullable: "NO" },
      { column_name: "created_at", data_type: "timestamp with time zone", is_nullable: "NO" },
      { column_name: "id", data_type: "uuid", is_nullable: "NO" },
      { column_name: "name", data_type: "text", is_nullable: "NO" },
      { column_name: "origins", data_type: "ARRAY", is_nullable: "NO" },
      { column_name: "secret_box", data_type: "bytea", is_nullable: "NO" },
      { column_name: "service", data_type: "text", is_nullable: "NO" },
      { column_name: "user_id", data_type: "uuid", is_nullable: "NO" },
      { column_name: "web", data_type: "text", is_nullable: "NO" },
    ]);
    const user = "00000000-0000-4000-8000-000000000003";
    await db.query("INSERT INTO users (id, email, email_key, name) VALUES ($1, $2, $2, 'B')", [
      user,
      "b@example.org",
    ]);
    const insert = (service: string) =>
      db.query(
        `INSERT INTO integration_connections (id, user_id, service, name, address, origins, secret_box)
         VALUES (gen_random_uuid(), $1, $2, 'Work', 'calendar.example.org', '{}', '\\x00')`,
        [user, service],
      );
    await insert("ics");
    await expect(insert("dropbox")).rejects.toThrow();
  });

  it("keeps a workspace's own groups apart from a directory's, and groups' grants and offers", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'groups'
          AND column_name = 'workspace_id'`,
    );
    expect(rows).toEqual([
      { table_name: "groups", column_name: "workspace_id", data_type: "uuid", is_nullable: "YES" },
    ]);
    const workspace = "00000000-0000-4000-8000-000000000002";
    const unit = "00000000-0000-4000-8000-000000000003";
    const group = "00000000-0000-4000-8000-000000000004";
    await db.query("INSERT INTO workspaces (id, name) VALUES ($1, 'W')", [workspace]);
    await db.query("INSERT INTO directories (id, kind, name) VALUES ('okta', 'scim', 'Okta')");
    await db.query("INSERT INTO groups (id, name, workspace_id) VALUES ($1, 'Design', $2)", [
      group,
      workspace,
    ]);
    // A workspace names a group once, without regard to case; a directory's group is no workspace's.
    await expect(
      db.query("INSERT INTO groups (id, name, workspace_id) VALUES ($1, 'design', $2)", [
        "00000000-0000-4000-8000-000000000005",
        workspace,
      ]),
    ).rejects.toThrow();
    await expect(
      db.query(
        "INSERT INTO groups (id, name, workspace_id, directory_id) VALUES ($1, 'Both', $2, 'okta')",
        ["00000000-0000-4000-8000-000000000006", workspace],
      ),
    ).rejects.toThrow();
    await db.query(
      "INSERT INTO units (id, workspace_id, kind, name) VALUES ($1, $2, 'team', 'T')",
      [unit, workspace],
    );
    await db.query(
      "INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, 'edit')",
      [unit, group],
    );
    await expect(
      db.query("UPDATE unit_group_grants SET level = 'owner' WHERE unit_id = $1", [unit]),
    ).rejects.toThrow();
    await db.query("INSERT INTO group_offers (group_id, workspace_id) VALUES ($1, $2)", [
      group,
      workspace,
    ]);
    // A group removed takes its grants and offers with it.
    await db.query("DELETE FROM groups WHERE id = $1", [group]);
    expect((await db.query("SELECT count(*)::int AS n FROM unit_group_grants")).rows).toEqual([
      { n: 0 },
    ]);
    expect((await db.query("SELECT count(*)::int AS n FROM group_offers")).rows).toEqual([
      { n: 0 },
    ]);
  });

  it("keeps a webhook's format, standard or slack, and its folder", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'webhooks'
          AND column_name IN ('format', 'folder')
        ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: "folder", data_type: "text", is_nullable: "NO", column_default: "''::text" },
      {
        column_name: "format",
        data_type: "text",
        is_nullable: "NO",
        column_default: "'standard'::text",
      },
    ]);
    await expect(
      db.query(
        `INSERT INTO webhooks (id, workspace_id, maker_id, url, secret, events, format)
         VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'https://x', 's', '{}', 'teams')`,
      ),
    ).rejects.toThrow();
  });

  it("keeps the admin's OAuth apps, their secrets sealed, and connections begun through them", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name IN ('integration_apps', 'integration_starts')
        ORDER BY table_name, column_name`,
    );
    expect(
      rows.map(
        (row) =>
          `${String(row.table_name)}.${String(row.column_name)} ${String(row.data_type)} ${String(row.is_nullable)}`,
      ),
    ).toEqual([
      "integration_apps.client_id text NO",
      "integration_apps.secret_box bytea NO",
      "integration_apps.service text NO",
      "integration_apps.updated_at timestamp with time zone NO",
      "integration_apps.url text NO",
      "integration_starts.account text YES",
      "integration_starts.answer_hash text YES",
      "integration_starts.connection_id uuid YES",
      "integration_starts.created_at timestamp with time zone NO",
      "integration_starts.expires_at timestamp with time zone NO",
      "integration_starts.id uuid NO",
      "integration_starts.message text YES",
      "integration_starts.outcome text YES",
      "integration_starts.service text NO",
      "integration_starts.state_hash text NO",
      "integration_starts.tokens_box bytea YES",
      "integration_starts.user_id uuid NO",
      "integration_starts.verifier_box bytea NO",
      "integration_starts.workspace_id uuid YES",
    ]);
    await expect(
      db.query(
        "INSERT INTO integration_apps (service, client_id, secret_box) VALUES ('dropbox', 'a', '\\x00')",
      ),
    ).rejects.toThrow();
  });

  it("keeps a workspace's sharing domains, proved addresses, and whom a link opens for", async () => {
    const db = await database();
    await migrate(db);
    const { rows } = await db.query(
      `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND ((table_name = 'users' AND column_name = 'email_proved_at')
            OR (table_name = 'share_links' AND column_name = 'audience')
            OR (table_name = 'link_visits' AND column_name = 'user_id')
            OR table_name = 'workspace_sharing')
        ORDER BY table_name, column_name`,
    );
    expect(rows).toEqual([
      { table_name: "link_visits", column_name: "user_id", data_type: "uuid", is_nullable: "YES" },
      { table_name: "share_links", column_name: "audience", data_type: "text", is_nullable: "NO" },
      {
        table_name: "users",
        column_name: "email_proved_at",
        data_type: "timestamp with time zone",
        is_nullable: "YES",
      },
      {
        table_name: "workspace_sharing",
        column_name: "admin_domains",
        data_type: "ARRAY",
        is_nullable: "YES",
      },
      {
        table_name: "workspace_sharing",
        column_name: "owner_domains",
        data_type: "ARRAY",
        is_nullable: "NO",
      },
      {
        table_name: "workspace_sharing",
        column_name: "updated_at",
        data_type: "timestamp with time zone",
        is_nullable: "NO",
      },
      {
        table_name: "workspace_sharing",
        column_name: "workspace_id",
        data_type: "uuid",
        is_nullable: "NO",
      },
    ]);
    // A link made as before opens for anyone, and no other audience is taken.
    const user = "00000000-0000-4000-8000-000000000001";
    const workspace = "00000000-0000-4000-8000-000000000002";
    const unit = "00000000-0000-4000-8000-000000000003";
    await db.query("INSERT INTO users (id, email, email_key, name) VALUES ($1, $2, $2, 'A')", [
      user,
      "a@example.org",
    ]);
    await db.query("INSERT INTO workspaces (id, name) VALUES ($1, 'W')", [workspace]);
    await db.query(
      "INSERT INTO units (id, workspace_id, kind, root_note) VALUES ($1, $2, 'page', 'n')",
      [unit, workspace],
    );
    await db.query(
      `INSERT INTO share_links (id, workspace_id, unit_id, token, level)
       VALUES ($1, $2, $3, 'nether_link_x', 'view')`,
      [user, workspace, unit],
    );
    expect((await db.query("SELECT audience FROM share_links")).rows).toEqual([
      { audience: "anyone" },
    ]);
    await expect(db.query("UPDATE share_links SET audience = 'friends'")).rejects.toThrow();
  });

  it("runs on a database a newer server migrated, unless a step since needs a newer server", async () => {
    const db = await database();
    await migrate(db);
    const next = schemaVersion + 1;
    // A newer server's step that only adds: this server runs on it, as the
    // previous release's pods do during a rolling upgrade (ADR 0082).
    await db.query("INSERT INTO schema_migrations (version, name) VALUES ($1, 'added')", [next]);
    expect(await migrate(db)).toEqual({ from: next, to: next });
    // One that removes what servers before this one read.
    await db.query(
      "INSERT INTO schema_migrations (version, name, readable_from) VALUES ($1, 'removed', $2)",
      [next + 1, schemaVersion],
    );
    expect(await migrate(db)).toEqual({ from: next + 1, to: next + 1 });
    // One that removes what this server reads.
    await db.query(
      "INSERT INTO schema_migrations (version, name, readable_from) VALUES ($1, 'removed', $2)",
      [next + 2, next],
    );
    await expect(migrate(db)).rejects.toThrow(NewerDatabase);
    await expect(migrate(db)).rejects.toThrow(
      `The database's schema is at version ${String(next + 2)}, newer than this server's ${String(schemaVersion)}, and needs a server at schema version ${String(next)} or later`,
    );
  });

  it("adds readable_from to the record an older server made, and keeps each step's", async () => {
    const db = await database();
    await db.query(`
      CREATE TABLE schema_migrations (
        version integer PRIMARY KEY,
        name text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    expect(await migrate(db)).toEqual({ from: 0, to: schemaVersion });
    const { rows } = await db.query(
      "SELECT version, readable_from FROM schema_migrations ORDER BY version",
    );
    expect(rows).toEqual(
      migrations.map((item) => ({
        version: item.version,
        readable_from: item.readableFrom ?? null,
      })),
    );
    // A contract step names a schema before its own.
    for (const migration of migrations) {
      if (migration.readableFrom === undefined) continue;
      expect(migration.readableFrom).toBeGreaterThanOrEqual(1);
      expect(migration.readableFrom).toBeLessThan(migration.version);
    }
  });
});

describe("passwords", () => {
  it("are kept as argon2id hashes, each with its own salt", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await hashPassword("correct horse battery")).not.toBe(hash);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong horse battery", hash)).toBe(false);
  });
});

describe("first-run setup", () => {
  const admin = {
    name: "Ada",
    email: "Ada@Example.org",
    password: "a long password",
    workspace: "Team",
  };

  async function start(code: string | undefined) {
    const db = await database();
    await migrate(db);
    app = await buildApp(config, { db, ...(code === undefined ? {} : { setupCode: code }) });
    return { db, server: app };
  }

  it("writes codes that are long, clear to read aloud, and new each time", () => {
    const code = newSetupCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    expect(newSetupCode()).not.toBe(code);
  });

  it("takes NETHER_SETUP_CODE, so every node accepts one code, read as a typed code is", async () => {
    const base = { NETHER_DATABASE_URL: "postgres://nether@localhost:5432/nether" };
    expect(readConfig(base).setupCode).toBeNull();
    const set = readConfig({ ...base, NETHER_SETUP_CODE: " abcd-efgh-jkmn-pqrs " }).setupCode;
    expect(set).toBe("abcd-efgh-jkmn-pqrs");
    const { server } = await start(set ?? undefined);
    const made = await server.inject({
      method: "POST",
      url: "/api/setup",
      payload: { ...admin, code: "ABCDEFGHJKMNPQRS" },
    });
    expect(made.statusCode).toBe(201);
    for (const code of ["too-short-code", "x".repeat(65)]) {
      expect(() => readConfig({ ...base, NETHER_SETUP_CODE: code })).toThrow(
        "NETHER_SETUP_CODE must be 16 to 64 characters",
      );
    }
  });

  it("makes the admin and the first workspace once, for the code the server logged", async () => {
    const code = newSetupCode();
    const { db, server } = await start(code);
    expect((await server.inject({ method: "GET", url: "/api/setup" })).json()).toEqual({
      needed: true,
    });

    const wrong = await server.inject({
      method: "POST",
      url: "/api/setup",
      payload: { ...admin, code: "AAAAA-AAAAA-AAAAA-AAAAA" },
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toEqual({
      statusCode: 403,
      error: "Forbidden",
      message: "That is not the setup code the server wrote to its log.",
    });
    expect(await setupNeeded(db)).toBe(true);

    // The code as someone types it: lowercase, without its dashes.
    const made = await server.inject({
      method: "POST",
      url: "/api/setup",
      payload: { ...admin, code: code.replaceAll("-", "").toLowerCase() },
    });
    expect(made.statusCode).toBe(201);
    const body = made.json<{
      token: string;
      user: { id: string; email: string; name: string };
      workspace: { id: string; name: string };
    }>();
    expect(body).toMatchObject({
      user: { email: "Ada@Example.org", name: "Ada", instanceAdmin: true },
      workspace: { name: "Team", role: "owner" },
    });
    // Setup signs the admin in.
    const me = await server.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(me.json()).toMatchObject({ user: { id: body.user.id } });

    const user = await db.query(
      "SELECT email_key, instance_admin, password_hash FROM users WHERE id = $1",
      [body.user.id],
    );
    expect(user.rows[0]).toMatchObject({ email_key: "ada@example.org", instance_admin: true });
    const hash = user.rows[0]?.password_hash;
    expect(typeof hash === "string" && (await verifyPassword(admin.password, hash))).toBe(true);
    const member = await db.query(
      "SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
      [body.workspace.id, body.user.id],
    );
    expect(member.rows).toEqual([{ role: "owner" }]);

    expect((await server.inject({ method: "GET", url: "/api/setup" })).json()).toEqual({
      needed: false,
    });
    const again = await server.inject({
      method: "POST",
      url: "/api/setup",
      payload: { ...admin, email: "eve@example.org", code },
    });
    expect(again.statusCode).toBe(409);
  });

  it("refuses without a code, and what the account cannot have", async () => {
    const closed = await start(undefined);
    const noCode = await closed.server.inject({
      method: "POST",
      url: "/api/setup",
      payload: { ...admin, code: "AAAAA-AAAAA-AAAAA-AAAAA" },
    });
    expect(noCode.statusCode).toBe(403);
    await app?.close();

    const code = newSetupCode();
    const { server } = await start(code);
    for (const payload of [
      { ...admin, code, password: "short" },
      { ...admin, code, email: "not an address" },
      { ...admin, code, name: "   " },
      { ...admin, code, workspace: "" },
    ]) {
      const response = await server.inject({ method: "POST", url: "/api/setup", payload });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });
});
