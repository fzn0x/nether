// Groups' grants in core (ADR 0089): what changes access with no role
// changed, a custom role mapped or a grant; `groupChanged` settling places
// where the group gives one and closing those it reaches; and grants taken
// where a group may be granted no more.
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { ServerEvents, fromServer } from "../src/events.ts";
import { dropUngrantable, givesAccess, grantable, groupChanged } from "../src/groups.ts";
import { type SetUp, type TestServer, setUp, startServer } from "./app.ts";

type Test = TestServer & SetUp;
let running: Test | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
});

const okta = {
  actor: { kind: "directory", id: "okta", name: "Okta" },
  origin: fromServer,
} as const;

async function start(): Promise<Test> {
  const server = await startServer();
  running = { ...server, ...(await setUp(server)) };
  await running.db.query(
    "INSERT INTO directories (id, kind, name) VALUES ('okta', 'scim', 'Okta')",
  );
  return running;
}

async function account(test: Test, name: string): Promise<string> {
  const id = randomUUID();
  await test.db.query("INSERT INTO users (id, email, email_key, name) VALUES ($1, $2, $2, $3)", [
    id,
    `${name.toLowerCase()}@example.org`,
    name,
  ]);
  return id;
}

async function directoryGroup(test: Test, name: string, members: string[]): Promise<string> {
  const id = randomUUID();
  await test.db.query("INSERT INTO groups (id, directory_id, name) VALUES ($1, 'okta', $2)", [
    id,
    name,
  ]);
  for (const user of members) {
    await test.db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)", [
      id,
      user,
    ]);
  }
  return id;
}

async function teamspace(test: Test): Promise<string> {
  const id = randomUUID();
  await test.db.query(
    "INSERT INTO units (id, workspace_id, kind, name) VALUES ($1, $2, 'team', 'Design')",
    [id, test.workspaceId],
  );
  return id;
}

describe("groups' grants in core", () => {
  it("say what changes access with no role changed: a custom role mapped, or a grant", async () => {
    const test = await start();
    const bare = await directoryGroup(test, "Bare", []);
    const granted = await directoryGroup(test, "Granted", []);
    expect(await givesAccess(test.db, [])).toBe(false);
    expect(await givesAccess(test.db, [bare])).toBe(false);
    await test.db.query(
      "INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, 'view')",
      [await teamspace(test), granted],
    );
    expect(await givesAccess(test.db, [bare, granted])).toBe(true);
  });

  it("settle a changed group's places, and close all it reaches where it grants", async () => {
    const test = await start();
    const ada = await account(test, "Ada2");
    const bea = await account(test, "Bea");
    const staff = await directoryGroup(test, "Staff", [ada, bea]);
    await test.db.query(
      "INSERT INTO group_workspaces (group_id, workspace_id, role) VALUES ($1, $2, 'member')",
      [staff, test.workspaceId],
    );
    const events = new ServerEvents();
    // Ada joined: her place is settled, and she alone changed.
    const joined = await test.db.transaction((tx) =>
      groupChanged(tx, { id: staff, name: "Staff" }, [ada], okta, events),
    );
    expect([...joined]).toEqual([ada]);
    // Settled already, Bea's place is unchanged; with a grant, she is closed anyway.
    await test.db.query(
      "INSERT INTO memberships (workspace_id, user_id, role, own_role) VALUES ($1, $2, 'member', 'none')",
      [test.workspaceId, bea],
    );
    const same = await test.db.transaction((tx) =>
      groupChanged(tx, { id: staff, name: "Staff" }, [bea], okta, events),
    );
    expect([...same]).toEqual([]);
    await test.db.query(
      "INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, 'edit')",
      [await teamspace(test), staff],
    );
    const granted = await test.db.transaction((tx) =>
      groupChanged(tx, { id: staff, name: "Staff" }, [bea], okta, events),
    );
    expect([...granted]).toEqual([bea]);
  });

  it("are taken where a group may be granted no more, and kept while it still may", async () => {
    const test = await start();
    const bea = await account(test, "Bea");
    const staff = await directoryGroup(test, "Staff", [bea]);
    const unit = await teamspace(test);
    await test.db.query("INSERT INTO group_offers (group_id, workspace_id) VALUES ($1, $2)", [
      staff,
      test.workspaceId,
    ]);
    await test.db.query(
      "INSERT INTO group_workspaces (group_id, workspace_id, role) VALUES ($1, $2, 'member')",
      [staff, test.workspaceId],
    );
    await test.db.query(
      "INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, 'edit')",
      [unit, staff],
    );
    // Mapped no more, but offered: its grants stay.
    await test.db.query("DELETE FROM group_workspaces WHERE group_id = $1", [staff]);
    expect(await grantable(test.db, staff, test.workspaceId)).toBe(true);
    expect(await test.db.transaction((tx) => dropUngrantable(tx, staff, test.workspaceId))).toEqual(
      [],
    );
    // Offered no more: they go, and its members are told.
    await test.db.query("DELETE FROM group_offers WHERE group_id = $1", [staff]);
    expect(await test.db.transaction((tx) => dropUngrantable(tx, staff, test.workspaceId))).toEqual(
      [bea],
    );
    expect((await test.db.query("SELECT 1 FROM unit_group_grants")).rows).toEqual([]);
    expect(await test.db.transaction((tx) => dropUngrantable(tx, staff, test.workspaceId))).toEqual(
      [],
    );
  });
});
