// A workspace's custom roles through the module's routes (ADR 0089): its
// owners make, change and delete them; anyone who sees its members lists
// them; a name is unique and none of the built-in roles'; settings that
// contradict each other are refused, and so is the 31st role; a change
// that leaves a teamspace with no one to manage it is refused; a role in
// use is not deleted; each change is told of; and while the feature is
// off, the routes are not there.
import { randomUUID } from "node:crypto";
import type { ServerEvent } from "@nether/server/src/events.ts";
import type { EnterpriseModule } from "@nether/server/src/enterprise.ts";
import { builtInSettings } from "@nether/server/src/places.ts";
import {
  type SetUp,
  type TestServer,
  bearer,
  setUp,
  startServer,
} from "@nether/server/test/app.ts";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { mostRoles } from "../src/roles.ts";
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

async function start(on = true): Promise<Test> {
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
  const server = await startServer({
    env: on ? { NETHER_ENTERPRISE_PERMISSIONS: "on" } : {},
    enterpriseModules: [permissionsModule, listening],
  });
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

async function join(
  test: Test,
  name: string,
  role: "admin" | "member" = "member",
): Promise<Person> {
  const invited = await call(test, owner(test), "POST", "/invitations", { role });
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

// What takes full access somewhere, a role cut below full has not.
const viewer = {
  general: "view",
  atMost: "view",
  teamspaces: "join",
  guests: false,
  shareLinks: false,
  publishing: false,
} as const;

async function make(test: Test, name: string, settings: object = viewer, base = "member") {
  return call(test, owner(test), "POST", "/roles", { name, base, settings });
}

async function made(test: Test, name: string, settings: object = viewer): Promise<string> {
  const answer = await make(test, name, settings);
  if (answer.statusCode !== 201) throw new Error(`No role: ${answer.body}`);
  return answer.json<{ id: string }>().id;
}

function told(test: Test, action: string): ServerEvent[] {
  return test.told.filter((event) => event.action === action);
}

describe("a workspace's custom roles", () => {
  it("are made by its owners and listed by those who see its members", async () => {
    const test = await start();
    const answer = await make(test, "  Viewer ");
    expect(answer.statusCode).toBe(201);
    const id = answer.json<{ id: string }>().id;
    const settings = { ...builtInSettings.member, ...viewer };
    expect(answer.json()).toEqual({
      id,
      name: "Viewer",
      base: "member",
      settings,
      members: 0,
      groups: 0,
    });
    expect(told(test, "role.created")).toMatchObject([
      {
        workspace: test.workspaceId,
        target: { type: "role", id, name: "Viewer" },
        details: { base: "member", settings },
      },
    ]);

    const bea = await join(test, "Bea");
    const listed = await call(test, bea, "GET", "/roles");
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      roles: [{ id, name: "Viewer", base: "member", settings, members: 0, groups: 0 }],
      builtIn: builtInSettings,
    });
    // An admin, and so anyone but an owner, makes none.
    const abe = await join(test, "Abe", "admin");
    expect(
      (await call(test, abe, "POST", "/roles", { name: "Editor", base: "member" })).json(),
    ).toMatchObject({
      message: "Only the workspace's owners make, change and remove its custom roles.",
    });
    // Someone in no such workspace learns nothing of it.
    expect((await call(test, bea, "GET", `/api/workspaces/${randomUUID()}/roles`)).statusCode).toBe(
      404,
    );
  });

  it("are listed to no one whose role sees no members", async () => {
    const test = await start();
    const hidden = await made(test, "Hidden", { members: "none" });
    const bea = await join(test, "Bea");
    await call(test, owner(test), "PATCH", `/members/${bea.id}`, {
      role: "member",
      customRole: hidden,
    });
    expect((await call(test, bea, "GET", "/roles")).json()).toMatchObject({
      message: "Your role in this workspace sees no one's role but your own.",
    });
  });

  it("have names of their own, settings that hold together, and at most thirty", async () => {
    const test = await start();
    expect((await make(test, "Owner")).json()).toMatchObject({
      message: "A custom role's name is not one of the built-in roles'.",
    });
    expect((await make(test, "   ")).statusCode).toBe(400);
    expect((await make(test, "Tab\tname")).statusCode).toBe(400);
    expect((await make(test, "x".repeat(61))).statusCode).toBe(400);
    expect((await make(test, "Viewer", viewer, "owner")).statusCode).toBe(400);
    expect((await make(test, "Wide", { general: "full", atMost: "edit" })).json()).toMatchObject({
      message: "General's level is no higher than the role's At most.",
    });
    expect((await make(test, "Maker", { atMost: "edit", general: "edit" })).json()).toMatchObject({
      message: "Making teamspaces takes At most at full access.",
    });
    expect(
      (await make(test, "Linker", { atMost: "edit", general: "edit", teamspaces: "join" })).json(),
    ).toMatchObject({ message: "Inviting guests takes At most at full access." });

    await made(test, "Viewer");
    expect((await make(test, "viewer")).json()).toMatchObject({
      message: "A custom role here has that name already.",
    });
    for (let count = 1; count < mostRoles; count++) await made(test, `Role ${String(count)}`);
    expect((await make(test, "One more")).json()).toMatchObject({
      message: "A workspace has at most 30 custom roles.",
    });
  });

  it("are changed by their owners, at once for those who hold them", async () => {
    const test = await start();
    const id = await made(test, "Viewer");
    await made(test, "Reader");
    const bea = await join(test, "Bea");
    await call(test, owner(test), "PATCH", `/members/${bea.id}`, {
      role: "member",
      customRole: id,
    });

    const changed = await call(test, owner(test), "PATCH", `/roles/${id}`, {
      name: "Commenter",
      settings: { general: "comment", atMost: "comment" },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      id,
      name: "Commenter",
      base: "member",
      settings: { general: "comment", atMost: "comment", teamspaces: "join" },
      members: 1,
      groups: 0,
    });
    const me = await call(test, bea, "GET", "/api/me");
    expect(me.json<{ workspaces: { may: object }[] }>().workspaces[0]?.may).toMatchObject({
      general: "comment",
      atMost: "comment",
    });
    expect(told(test, "role.changed")).toMatchObject([
      {
        target: { type: "role", id, name: "Commenter" },
        details: {
          base: "member",
          from: { name: "Viewer", settings: { general: "view" } },
          to: { name: "Commenter", settings: { general: "comment" } },
        },
      },
    ]);

    // Nothing changed is not told of.
    await call(test, owner(test), "PATCH", `/roles/${id}`, { name: "Commenter" });
    expect(told(test, "role.changed")).toHaveLength(1);
    expect(
      (await call(test, owner(test), "PATCH", `/roles/${id}`, { name: "READER" })).json(),
    ).toMatchObject({ message: "A custom role here has that name already." });
    expect(
      (
        await call(test, owner(test), "PATCH", `/roles/${id}`, { settings: { general: "full" } })
      ).json(),
    ).toMatchObject({ message: "General's level is no higher than the role's At most." });
    expect((await call(test, bea, "PATCH", `/roles/${id}`, { name: "Mine" })).statusCode).toBe(403);
    expect(
      (await call(test, owner(test), "PATCH", `/roles/${randomUUID()}`, { name: "None" }))
        .statusCode,
    ).toBe(404);
  });

  it("are not changed to leave a teamspace with no one to manage it", async () => {
    const test = await start();
    const id = await made(test, "Lead", {});
    const bea = await join(test, "Bea");
    await call(test, owner(test), "PATCH", `/members/${bea.id}`, {
      role: "member",
      customRole: id,
    });
    const design = await call(test, bea, "POST", "/teamspaces", { name: "Design" });
    expect(design.statusCode).toBe(201);
    const refused = await call(test, owner(test), "PATCH", `/roles/${id}`, { settings: viewer });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      message:
        "This would leave the teamspace Design with no one to manage it: give someone else full access there first.",
    });
    const listed = await call(test, owner(test), "GET", "/roles");
    expect(listed.json<{ roles: { settings: object }[] }>().roles[0]?.settings).toEqual(
      builtInSettings.member,
    );
  });

  it("are deleted only when no member, group or open invitation holds them", async () => {
    const test = await start();
    const id = await made(test, "Viewer");
    const bea = await join(test, "Bea");
    await call(test, owner(test), "PATCH", `/members/${bea.id}`, {
      role: "member",
      customRole: id,
    });
    const invited = await call(test, owner(test), "POST", "/invitations", {
      role: "member",
      customRole: id,
    });
    const remove = () => call(test, owner(test), "DELETE", `/roles/${id}`);
    expect((await remove()).json()).toMatchObject({
      message:
        "1 members, 0 groups and 1 open invitations hold the role Viewer: give them another first.",
    });
    await call(test, owner(test), "PATCH", `/members/${bea.id}`, { role: "member" });
    expect((await remove()).statusCode).toBe(409);
    await call(test, owner(test), "DELETE", `/invitations/${invited.json<{ id: string }>().id}`);
    expect((await remove()).statusCode).toBe(204);
    expect(told(test, "role.deleted")).toMatchObject([
      { target: { type: "role", id, name: "Viewer" }, details: { base: "member" } },
    ]);
    expect((await remove()).statusCode).toBe(404);
    expect((await call(test, owner(test), "GET", "/roles")).json()).toMatchObject({ roles: [] });
  });

  it("have no routes while advanced permissions are off", async () => {
    const test = await start(false);
    expect((await call(test, owner(test), "GET", "/roles")).statusCode).toBe(404);
    expect((await make(test, "Viewer")).statusCode).toBe(404);
  });
});
