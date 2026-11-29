// Groups granted teamspaces and pages (ADR 0089): a workspace's own groups,
// made and changed by those whose role manages members, with full access to
// all a group is granted to change its members; groups' grants, by anyone
// with full access to the unit, reaching the group's members in the
// workspace who may open it, restricted pages too; a directory's groups
// mapped or offered to a workspace; the console's offers, whose removal
// takes the grants; what the feature holds; and nothing of it while off.
import { randomUUID } from "node:crypto";
import type { ServerEvent } from "@nether/server/src/events.ts";
import type { EnterpriseModule } from "@nether/server/src/enterprise.ts";
import {
  type SetUp,
  type TestServer,
  bearer,
  setUp,
  startServer,
} from "@nether/server/test/app.ts";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { permissionsModule } from "../src/index.ts";

type Test = TestServer & SetUp & { readonly told: ServerEvent[] };
interface Person {
  readonly token: string;
  readonly id: string;
}

let running: Test | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
});

async function start(env: Record<string, string> = { NETHER_ENTERPRISE_PERMISSIONS: "on" }) {
  const told: ServerEvent[] = [];
  const listening: EnterpriseModule = {
    feature: "audit",
    plugin: (_app, { events }) => {
      events.listen((event) => {
        told.push(event);
        return Promise.resolve();
      });
      return Promise.resolve();
    },
  };
  const server = await startServer({ env, enterpriseModules: [permissionsModule, listening] });
  running = { ...server, ...(await setUp(server)), told };
  return running;
}

const owner = (test: Test): Person => ({ token: test.token, id: test.userId });

function call(
  test: Test,
  person: Person,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  payload?: object,
): Promise<LightMyRequestResponse> {
  return test.server.inject({
    method,
    url: path.startsWith("/api/") ? path : `/api/workspaces/${test.workspaceId}${path}`,
    headers: bearer(person.token),
    ...(payload === undefined ? {} : { payload }),
  });
}

async function join(test: Test, name: string): Promise<Person> {
  const invited = await call(test, owner(test), "POST", "/invitations", { role: "member" });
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

async function teamspace(test: Test, name: string): Promise<string> {
  const made = await call(test, owner(test), "POST", "/teamspaces", { name });
  if (made.statusCode !== 201) throw new Error(made.body);
  return made.json<{ id: string }>().id;
}

async function group(test: Test, name: string, members: Person[] = [], by = owner(test)) {
  const made = await call(test, by, "POST", "/groups", {
    name,
    members: members.map((each) => each.id),
  });
  if (made.statusCode !== 201) throw new Error(made.body);
  return made.json<{ id: string }>().id;
}

async function levels(test: Test, person: Person): Promise<Record<string, string>> {
  const listed = await call(test, person, "GET", "/units");
  return Object.fromEntries(
    listed
      .json<{ units: { id: string; level: string }[] }>()
      .units.map((unit) => [unit.id, unit.level]),
  );
}

function grant(test: Test, unit: string, to: string, level: string, by = owner(test)) {
  return call(test, by, "PUT", `/units/${unit}/groups/${to}`, { level });
}

function told(test: Test, action: string): ServerEvent[] {
  return test.told.filter((event) => event.action === action);
}

/** A directory's group, in the database, with its members. */
async function directoryGroup(test: Test, name: string, members: Person[]): Promise<string> {
  await test.db.query(
    "INSERT INTO directories (id, kind, name) VALUES ('okta', 'scim', 'Okta') ON CONFLICT DO NOTHING",
  );
  const id = randomUUID();
  await test.db.query("INSERT INTO groups (id, directory_id, name) VALUES ($1, 'okta', $2)", [
    id,
    name,
  ]);
  for (const member of members) {
    await test.db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)", [
      id,
      member.id,
    ]);
  }
  return id;
}

describe("a workspace's own group", () => {
  it("is granted a teamspace, which its members open, as they join and leave it", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const cal = await join(test, "Cal");
    const design = await teamspace(test, "Design");
    const writers = await group(test, "Writers", [bea]);
    expect(told(test, "group.created")).toMatchObject([
      { workspace: test.workspaceId, target: { type: "group", id: writers, name: "Writers" } },
    ]);
    expect(await levels(test, bea)).not.toHaveProperty(design);

    expect((await grant(test, design, writers, "edit")).json()).toEqual({
      group: writers,
      level: "edit",
    });
    expect(told(test, "grant.set").at(-1)).toMatchObject({
      target: { type: "group", id: writers, name: "Writers" },
      details: { unit: design, kind: "team", from: null, to: "edit" },
    });
    expect(await levels(test, bea)).toMatchObject({ [design]: "edit" });
    expect(await levels(test, cal)).not.toHaveProperty(design);
    expect((await call(test, bea, "GET", `/units/${design}/groups`)).json()).toEqual({
      groups: [{ id: writers, name: "Writers", kind: "workspace", level: "edit", members: 1 }],
    });
    // Those with full access learn which members it reaches.
    expect((await call(test, owner(test), "GET", `/units/${design}/groups`)).json()).toEqual({
      groups: [
        {
          id: writers,
          name: "Writers",
          kind: "workspace",
          level: "edit",
          members: 1,
          people: [bea.id],
        },
      ],
    });

    // Joining the group opens it; leaving closes it.
    expect(
      (await call(test, owner(test), "PUT", `/groups/${writers}/members/${cal.id}`)).statusCode,
    ).toBe(200);
    expect(told(test, "group.member_added").at(-1)).toMatchObject({
      workspace: test.workspaceId,
      target: { type: "account", id: cal.id },
    });
    expect(await levels(test, cal)).toMatchObject({ [design]: "edit" });
    expect(
      (await call(test, owner(test), "DELETE", `/groups/${writers}/members/${bea.id}`)).statusCode,
    ).toBe(204);
    expect(await levels(test, bea)).not.toHaveProperty(design);

    // A group's full access keeps no teamspace managed: its maker keeps it.
    await grant(test, design, writers, "full");
    expect(
      (await call(test, owner(test), "DELETE", `/units/${design}/grants/${test.userId}`)).json(),
    ).toMatchObject({ message: "It keeps someone with full access." });

    expect(
      (await call(test, owner(test), "DELETE", `/units/${design}/groups/${writers}`)).statusCode,
    ).toBe(204);
    expect(told(test, "grant.removed").at(-1)).toMatchObject({
      target: { type: "group", id: writers },
      details: { from: "full" },
    });
    expect(await levels(test, cal)).not.toHaveProperty(design);
  });

  it("counts on a restricted page, and reaches no one whose role joins no teamspaces", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const gus = await join(test, "Gus");
    await test.db.query("UPDATE memberships SET role = 'guest' WHERE user_id = $1", [gus.id]);
    const shared = await call(test, owner(test), "POST", "/pages", {
      note: randomUUID(),
      restricted: true,
    });
    const page = shared.json<{ id: string }>().id;
    const design = await teamspace(test, "Design");
    const readers = await group(test, "Readers", [bea, gus]);
    expect(await levels(test, bea)).not.toHaveProperty(page);
    await grant(test, page, readers, "comment");
    await grant(test, design, readers, "view");
    expect(await levels(test, bea)).toMatchObject({ [page]: "comment", [design]: "view" });
    // A guest opens the page, never the teamspace.
    const guests = await levels(test, gus);
    expect(guests).toMatchObject({ [page]: "comment" });
    expect(guests).not.toHaveProperty(design);
    // Its own grant and its group's: the higher holds.
    await call(test, owner(test), "PUT", `/units/${page}/grants/${bea.id}`, { level: "edit" });
    expect(await levels(test, bea)).toMatchObject({ [page]: "edit" });
  });

  it("is made and changed by roles that manage members, with full access to all it is granted", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const cal = await join(test, "Cal");
    // A member sees and manages no groups' members.
    expect((await call(test, bea, "POST", "/groups", { name: "Mine" })).json()).toMatchObject({
      message: "Your role in this workspace manages no groups.",
    });
    const manager = randomUUID();
    await test.db.query(
      `INSERT INTO custom_roles (id, workspace_id, name, base, settings)
       VALUES ($1, $2, 'Manager', 'member', $3::jsonb)`,
      [manager, test.workspaceId, JSON.stringify({ members: "manage" })],
    );
    await call(test, owner(test), "PATCH", `/members/${cal.id}`, {
      role: "member",
      customRole: manager,
    });
    const team = await group(test, "Team", [], cal);
    expect((await call(test, cal, "POST", "/groups", { name: "team" })).json()).toMatchObject({
      message: "A group here has that name already.",
    });
    expect(
      (
        await call(test, cal, "POST", "/groups", { name: "Others", members: [randomUUID()] })
      ).json(),
    ).toMatchObject({ message: "A group's members are the workspace's members and guests." });
    expect((await call(test, cal, "PATCH", `/groups/${team}`, { name: "Core" })).json()).toEqual({
      id: team,
      name: "Core",
    });
    expect(told(test, "group.changed").at(-1)).toMatchObject({
      details: { from: "Team", to: "Core" },
    });
    expect((await call(test, cal, "PUT", `/groups/${team}/members/${bea.id}`)).statusCode).toBe(
      200,
    );

    // Granted a teamspace Cal has no full access to, its members are no longer Cal's to change.
    const design = await teamspace(test, "Design");
    await grant(test, design, team, "edit");
    const refused = await call(test, cal, "DELETE", `/groups/${team}/members/${bea.id}`);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      message: "Changing this group's members takes full access to everything it is granted.",
    });
    expect((await call(test, cal, "DELETE", `/groups/${team}`)).statusCode).toBe(403);
    // Its owner has it, and the group goes with its grants.
    expect((await call(test, owner(test), "DELETE", `/groups/${team}`)).statusCode).toBe(204);
    expect(await levels(test, bea)).not.toHaveProperty(design);
    expect(told(test, "group.deleted").at(-1)).toMatchObject({
      workspace: test.workspaceId,
      details: { members: 1 },
    });
    expect((await call(test, owner(test), "DELETE", `/groups/${team}`)).statusCode).toBe(404);
  });

  it("loses a member who leaves the workspace", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const writers = await group(test, "Writers", [bea]);
    expect((await call(test, owner(test), "DELETE", `/members/${bea.id}`)).statusCode).toBe(204);
    const { rows } = await test.db.query("SELECT user_id FROM group_members WHERE group_id = $1", [
      writers,
    ]);
    expect(rows).toEqual([]);
  });
});

describe("a directory's groups", () => {
  it("are granted where they are mapped or offered, and lose their grants with the offer", async () => {
    const test = await start();
    const bea = await join(test, "Bea");
    const design = await teamspace(test, "Design");
    const mapped = await directoryGroup(test, "Mapped", [bea]);
    await test.db.query(
      "INSERT INTO group_workspaces (group_id, workspace_id, role) VALUES ($1, $2, 'member')",
      [mapped, test.workspaceId],
    );
    const offered = await directoryGroup(test, "Offered", [bea]);
    const elsewhere = await directoryGroup(test, "Elsewhere", [bea]);
    const own = await group(test, "Own");

    // Offered on the console, for access alone.
    expect(
      (
        await call(
          test,
          owner(test),
          "PUT",
          `/api/admin/group-offers/${offered}/${test.workspaceId}`,
        )
      ).statusCode,
    ).toBe(204);
    expect(told(test, "group.workspace_set").at(-1)).toMatchObject({
      workspace: test.workspaceId,
      target: { type: "group", id: offered, name: "Offered" },
      details: { access: true },
    });
    const listed = await call(test, bea, "GET", "/groups");
    expect(listed.json()).toEqual({
      groups: [
        {
          id: mapped,
          name: "Mapped",
          kind: "directory",
          directory: { id: "okta", name: "Okta" },
          role: "member",
          members: 1,
        },
        {
          id: offered,
          name: "Offered",
          kind: "directory",
          directory: { id: "okta", name: "Okta" },
          role: null,
          members: 1,
        },
        { id: own, name: "Own", kind: "workspace", directory: null, role: null, members: 0 },
      ],
    });
    expect((await grant(test, design, elsewhere, "edit")).statusCode).toBe(404);
    expect((await grant(test, design, offered, "edit")).statusCode).toBe(200);
    expect(await levels(test, bea)).toMatchObject({ [design]: "edit" });
    const offers = await call(test, owner(test), "GET", "/api/admin/group-offers");
    expect(offers.json<{ offers: unknown[] }>().offers).toEqual([
      {
        group: { id: offered, name: "Offered", directory: { id: "okta", name: "Okta" } },
        workspace: { id: test.workspaceId, name: "Team" },
      },
    ]);
    // What turning the feature off would change: a custom role held, and the group's grant.
    const viewer = randomUUID();
    await test.db.query(
      `INSERT INTO custom_roles (id, workspace_id, name, base) VALUES ($1, $2, 'Viewer', 'member')`,
      [viewer, test.workspaceId],
    );
    await test.db.query("UPDATE memberships SET custom_role = $1 WHERE user_id = $2", [
      viewer,
      bea.id,
    ]);
    expect((await call(test, owner(test), "GET", "/api/admin/permissions/held")).json()).toEqual({
      customRoles: 1,
      groupGrants: 1,
    });

    // The offer gone, its grants there go too.
    const path = `/api/admin/group-offers/${offered}/${test.workspaceId}`;
    expect((await call(test, owner(test), "DELETE", path)).statusCode).toBe(204);
    expect(await levels(test, bea)).not.toHaveProperty(design);
    expect((await call(test, owner(test), "DELETE", path)).statusCode).toBe(404);
    // Only instance admins offer.
    expect((await call(test, bea, "PUT", path)).statusCode).toBe(403);
  });
});

describe("advanced permissions turned off", () => {
  it("leave groups' grants in place, opening nothing, and the routes are not there", async () => {
    const test = await start({});
    const turn = (on: boolean) =>
      call(test, owner(test), "PUT", "/api/instance/features/permissions", { on });
    expect((await turn(true)).statusCode).toBe(200);
    const bea = await join(test, "Bea");
    const design = await teamspace(test, "Design");
    const writers = await group(test, "Writers", [bea]);
    await grant(test, design, writers, "edit");
    expect(await levels(test, bea)).toMatchObject({ [design]: "edit" });
    expect((await turn(false)).statusCode).toBe(200);
    expect(await levels(test, bea)).not.toHaveProperty(design);
    expect((await call(test, owner(test), "GET", "/groups")).statusCode).toBe(404);
    expect((await call(test, owner(test), "GET", "/api/admin/permissions/held")).statusCode).toBe(
      404,
    );
    expect((await turn(true)).statusCode).toBe(200);
    expect(await levels(test, bea)).toMatchObject({ [design]: "edit" });
  });
});
