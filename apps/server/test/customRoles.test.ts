// Custom roles in core (ADR 0089, part 2): a workspace's custom role sets
// its base's settings otherwise; an account's settings are the most of its
// own role and its groups' roles; At most cuts every level it opens; no
// one but an owner gives a role that may do more than theirs, changes
// their own role, or leaves a teamspace with no one to manage it; an
// invitation carries a custom role into the membership it makes; and
// while advanced permissions are off, each custom role acts as its base.
import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { EnterpriseModule } from "../src/enterprise.ts";
import { type RoleSettings, builtInSettings, covers, mostOf, readSettings } from "../src/places.ts";
import { type SetUp, type TestServer, bearer, setUp, startServer } from "./app.ts";

type Test = TestServer & SetUp;
interface Person {
  readonly token: string;
  readonly id: string;
}

let running: Test | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
});

/** The `permissions` feature, with a module of the test's own: its roles are made here in SQL. */
const permissions: EnterpriseModule = {
  feature: "permissions",
  plugin: () => Promise.resolve(),
};

async function start(on = true): Promise<Test> {
  const server = await startServer({
    env: on ? { NETHER_ENTERPRISE_PERMISSIONS: "on" } : {},
    enterpriseModules: [permissions],
  });
  running = { ...server, ...(await setUp(server)) };
  return running;
}

const owner = (test: Test): Person => ({ token: test.token, id: test.userId });

function call(
  test: Test,
  person: Person,
  method: string,
  path: string,
  payload?: object,
): Promise<LightMyRequestResponse> {
  return test.server.inject({
    method: method as "GET",
    url: path.startsWith("/api/") ? path : `/api/workspaces/${test.workspaceId}${path}`,
    headers: bearer(person.token),
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Someone who accepts an invitation the owner makes, with what it gives. */
async function join(
  test: Test,
  name: string,
  invite: { role: "admin" | "member"; customRole?: string } = { role: "member" },
): Promise<Person> {
  const invited = await call(test, owner(test), "POST", "/invitations", invite);
  if (invited.statusCode !== 201) throw new Error(`No invitation: ${invited.body}`);
  const accepted = await test.server.inject({
    method: "POST",
    url: "/api/invitations/accept",
    payload: {
      token: invited.json<{ token: string }>().token,
      name,
      email: `${name.toLowerCase()}@example.org`,
      password: `${name}'s long password`,
    },
  });
  const body = accepted.json<{ token: string; user: { id: string } }>();
  return { token: body.token, id: body.user.id };
}

/** A custom role of the workspace, as the permissions module keeps one. */
async function role(
  test: Test,
  name: string,
  base: "admin" | "member" | "guest",
  settings: Partial<RoleSettings>,
): Promise<string> {
  const id = randomUUID();
  await test.db.query(
    `INSERT INTO custom_roles (id, workspace_id, name, base, settings)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [id, test.workspaceId, name, base, JSON.stringify(settings)],
  );
  return id;
}

/** A Viewer: a member who reads General and what they are given, and writes nothing. */
// What takes full access somewhere, a role cut below full has not.
const viewer = {
  general: "view",
  atMost: "view",
  teamspaces: "join",
  guests: false,
  shareLinks: false,
  publishing: false,
} as const;

function give(test: Test, by: Person, user: Person, body: object) {
  return call(test, by, "PATCH", `/members/${user.id}`, body);
}

async function levels(test: Test, person: Person): Promise<Record<string, string>> {
  const listed = await call(test, person, "GET", "/units");
  return Object.fromEntries(
    listed
      .json<{ units: { id: string; level: string }[] }>()
      .units.map((unit) => [unit.id, unit.level]),
  );
}

async function me(test: Test, person: Person) {
  const answer = await call(test, person, "GET", "/api/me");
  const body = answer.json<{
    permissions: boolean;
    workspaces: { id: string; role: string; may: RoleSettings; customRoles: unknown[] }[];
  }>();
  const workspace = body.workspaces.find((each) => each.id === test.workspaceId);
  if (workspace === undefined) throw new Error("Not in the workspace.");
  return { permissions: body.permissions, ...workspace };
}

async function teamspace(test: Test, person: Person, name: string): Promise<string> {
  const made = await call(test, person, "POST", "/teamspaces", { name });
  if (made.statusCode !== 201) throw new Error(`No teamspace: ${made.body}`);
  return made.json<{ id: string }>().id;
}

describe("a custom role's settings", () => {
  it("are read from what is kept, each missing or unknown one its base's", () => {
    expect(
      readSettings({ general: "view", export: false, members: "all" }, builtInSettings.member),
    ).toEqual({ ...builtInSettings.member, general: "view", export: false });
    expect(readSettings(null, builtInSettings.guest)).toEqual(builtInSettings.guest);
    expect(readSettings([], builtInSettings.guest)).toEqual(builtInSettings.guest);
  });

  it("join by the most of each, and cover only what is as much in every one", () => {
    const reader = { ...builtInSettings.member, general: "view", atMost: "view" } as const;
    const inviter = { ...builtInSettings.guest, members: "invite", export: false } as const;
    expect(mostOf(reader, inviter)).toEqual({ ...reader, atMost: "full", members: "invite" });
    expect(covers(builtInSettings.admin, reader)).toBe(true);
    expect(covers(reader, builtInSettings.member)).toBe(false);
    expect(covers(builtInSettings.member, { ...builtInSettings.member, workspace: true })).toBe(
      false,
    );
  });
});

describe("custom roles", () => {
  it("cut what a member opens to At most, and give the apps what it may do", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const design = await teamspace(test, owner(test), "Design");
    expect(
      (await call(test, owner(test), "PUT", `/units/${design}/grants/${bea.id}`, { level: "edit" }))
        .statusCode,
    ).toBe(200);
    const id = await role(test, "Viewer", "member", viewer);

    const given = await give(test, owner(test), bea, { role: "member", customRole: id });
    expect(given.statusCode).toBe(200);
    expect(given.json()).toEqual({ id: bea.id, role: "member", customRole: id });
    expect(await levels(test, bea)).toMatchObject({ general: "view", [design]: "view" });
    expect(await me(test, bea)).toMatchObject({
      permissions: true,
      role: "member",
      may: { ...builtInSettings.member, ...viewer },
      customRoles: [{ id, name: "Viewer", group: null }],
    });
    // What its settings take away, the server refuses.
    expect((await call(test, bea, "POST", "/teamspaces", { name: "Mine" })).statusCode).toBe(403);

    // The members list names it beside its base.
    const members = await call(test, owner(test), "GET", "/members");
    expect(
      members
        .json<{ members: { id: string; customRole: unknown }[] }>()
        .members.find((each) => each.id === bea.id),
    ).toMatchObject({ role: "member", customRole: { id, name: "Viewer" } });

    // The built-in role again, and the levels it gives.
    expect((await give(test, owner(test), bea, { role: "member" })).statusCode).toBe(200);
    expect(await levels(test, bea)).toMatchObject({ general: "full", [design]: "edit" });
    expect((await me(test, bea)).customRoles).toEqual([]);
  });

  it("join an own role and two groups' roles by the most of each setting", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const viewerId = await role(test, "Viewer", "member", viewer);
    const writer = await role(test, "Writer", "member", {
      general: "edit",
      atMost: "edit",
      teamspaces: "join",
      export: false,
    });
    const inviter = await role(test, "Inviter", "member", {
      general: "view",
      atMost: "full",
      members: "invite",
      export: false,
    });
    expect(
      (await give(test, owner(test), bea, { role: "member", customRole: viewerId })).statusCode,
    ).toBe(200);
    await test.db.query("INSERT INTO directories (id, kind, name) VALUES ('okta', 'scim', 'Okta')");
    const groups = new Map<string, string>();
    for (const [name, custom] of [
      ["Writers", writer],
      ["Recruiters", inviter],
    ] as const) {
      const group = randomUUID();
      groups.set(name, group);
      await test.db.query("INSERT INTO groups (id, directory_id, name) VALUES ($1, 'okta', $2)", [
        group,
        name,
      ]);
      await test.db.query(
        `INSERT INTO group_workspaces (group_id, workspace_id, role, custom_role)
         VALUES ($1, $2, 'member', $3)`,
        [group, test.workspaceId, custom],
      );
      await test.db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)", [
        group,
        bea.id,
      ]);
    }

    const place = await me(test, bea);
    expect(place.may).toEqual({
      ...builtInSettings.member,
      general: "edit",
      atMost: "full",
      members: "invite",
    });
    expect(place.customRoles).toEqual([
      { id: viewerId, name: "Viewer", group: null },
      { id: inviter, name: "Inviter", group: { id: groups.get("Recruiters"), name: "Recruiters" } },
      { id: writer, name: "Writer", group: { id: groups.get("Writers"), name: "Writers" } },
    ]);
    expect(await levels(test, bea)).toMatchObject({ general: "edit" });
  });

  it("are given by no one whose own role may do less, and changed by no one but an owner for themselves", async () => {
    const test = await start();
    const manager = await role(test, "Manager", "member", { members: "manage" });
    const publisher = await role(test, "Publisher", "member", { workspace: true });
    const viewerId = await role(test, "Viewer", "member", viewer);
    const cleo = await join(test, "Cleo", { role: "member", customRole: manager });
    const dan = await join(test, "Dan");

    expect(
      (await give(test, cleo, dan, { role: "member", customRole: publisher })).json(),
    ).toMatchObject({
      message: "Your role gives no role that may do more than your own.",
    });
    expect((await give(test, cleo, dan, { role: "admin" })).statusCode).toBe(403);
    expect((await give(test, cleo, dan, { role: "member", customRole: viewerId })).statusCode).toBe(
      200,
    );
    expect((await give(test, cleo, cleo, { role: "member" })).json()).toMatchObject({
      message: "Only an owner changes their own role.",
    });
    // A role is given on its own base, and only one of the workspace's.
    expect(
      (await give(test, owner(test), dan, { role: "admin", customRole: viewerId })).json(),
    ).toMatchObject({
      message: "The role Viewer is based on member: give it as member.",
    });
    expect(
      (await give(test, owner(test), dan, { role: "member", customRole: randomUUID() })).statusCode,
    ).toBe(404);
  });

  it("leave no teamspace with no one to manage it", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    await teamspace(test, bea, "Design");
    const viewerId = await role(test, "Viewer", "member", viewer);
    const refused = await give(test, owner(test), bea, { role: "member", customRole: viewerId });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      message:
        "This would leave the teamspace Design with no one to manage it: give someone else full access there first.",
    });
    const kept = await test.db.query(
      "SELECT custom_role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
      [test.workspaceId, bea.id],
    );
    expect(kept.rows[0]?.custom_role).toBeNull();
  });

  it("come with an invitation into the membership it makes", async () => {
    const test = await start();
    const viewerId = await role(test, "Viewer", "member", viewer);
    const invited = await call(test, owner(test), "POST", "/invitations", {
      role: "member",
      customRole: viewerId,
    });
    expect(invited.statusCode).toBe(201);
    expect(invited.json()).toMatchObject({
      role: "member",
      customRole: { id: viewerId, name: "Viewer" },
    });
    const { token } = invited.json<{ token: string }>();
    const looked = await test.server.inject({
      method: "POST",
      url: "/api/invitations/lookup",
      payload: { token },
    });
    expect(looked.json()).toMatchObject({ customRole: { id: viewerId, name: "Viewer" } });
    const listed = await call(test, owner(test), "GET", "/invitations");
    expect(listed.json<{ invitations: unknown[] }>().invitations).toContainEqual(
      expect.objectContaining({ customRole: { id: viewerId, name: "Viewer" } }),
    );
    const accepted = await test.server.inject({
      method: "POST",
      url: "/api/invitations/accept",
      payload: { token, name: "Eve", email: "eve@example.org", password: "Eve's long password" },
    });
    const eve = {
      token: accepted.json<{ token: string }>().token,
      id: accepted.json<{ user: { id: string } }>().user.id,
    };
    expect((await me(test, eve)).customRoles).toEqual([
      { id: viewerId, name: "Viewer", group: null },
    ]);
    expect(await levels(test, eve)).toMatchObject({ general: "view" });

    // Only on its base, and to no more than the inviter's own.
    expect(
      (
        await call(test, owner(test), "POST", "/invitations", {
          role: "admin",
          customRole: viewerId,
        })
      ).statusCode,
    ).toBe(400);
    const inviter = await role(test, "Inviter", "member", { members: "invite", export: false });
    const fay = await join(test, "Fay", { role: "member", customRole: inviter });
    const higher = await call(test, fay, "POST", "/invitations", { role: "member" });
    expect(higher.json()).toMatchObject({
      message: "Your role invites to no role that may do more than your own.",
    });
    expect(
      (await call(test, fay, "POST", "/invitations", { role: "member", customRole: inviter }))
        .statusCode,
    ).toBe(201);
  });

  it("are named in the public API's workspaces", async () => {
    const test = await start();
    const viewerId = await role(test, "Viewer", "member", viewer);
    const bea = await join(test, "Bea", { role: "member", customRole: viewerId });
    const made = await call(test, bea, "POST", "/api/tokens", {
      name: "Script",
      access: "read",
      password: "Bea's long password",
    });
    const secret = made.json<{ token: string }>().token;
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/v1/workspaces",
      headers: bearer(secret),
    });
    expect(listed.json<{ workspaces: unknown[] }>().workspaces).toEqual([
      expect.objectContaining({
        id: test.workspaceId,
        role: "member",
        customRoles: [{ id: viewerId, name: "Viewer", group: null }],
      }),
    ]);
  });

  it("act as their base while advanced permissions are off, and are not given", async () => {
    const test = await start(false);
    const bea = await join(test, "Bea");
    const viewerId = await role(test, "Viewer", "member", viewer);
    expect(
      (await give(test, owner(test), bea, { role: "member", customRole: viewerId })).json(),
    ).toMatchObject({
      message: "Advanced permissions are off on this server: a custom role gives nothing.",
    });
    expect(
      (
        await call(test, owner(test), "POST", "/invitations", {
          role: "member",
          customRole: viewerId,
        })
      ).statusCode,
    ).toBe(409);
    // Given while it was on, kept and doing nothing.
    await test.db.query(
      "UPDATE memberships SET custom_role = $3 WHERE workspace_id = $1 AND user_id = $2",
      [test.workspaceId, bea.id, viewerId],
    );
    expect(await me(test, bea)).toMatchObject({
      permissions: false,
      may: builtInSettings.member,
      customRoles: [],
    });
    expect(await levels(test, bea)).toMatchObject({ general: "full" });

    const turned = await call(test, owner(test), "PUT", "/api/instance/features/permissions", {
      on: true,
    });
    expect(turned.statusCode).toBe(200);
    expect(await me(test, bea)).toMatchObject({
      permissions: true,
      may: { ...builtInSettings.member, ...viewer },
    });
    expect(await levels(test, bea)).toMatchObject({ general: "view" });
  });
});
