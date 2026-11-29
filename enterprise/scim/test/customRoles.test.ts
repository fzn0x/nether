// A directory's groups and custom roles (ADR 0089): an instance admin maps
// a group to a workspace at one of its custom roles, on the role it gives
// as its base, while advanced permissions are on; its members hold it
// beside their own; a change of it closes their connections, as a group
// they join or leave by an LDAP run does; and a removed directory leaves
// its groups' custom roles with those it placed.
import { randomUUID } from "node:crypto";
import { ServerEvents, fromServer } from "@nether/server/src/events.ts";
import { Permissions, placeOf } from "@nether/server/src/places.ts";
import { afterEach, describe, expect, it } from "vitest";
import { lockGroup, setAccountGroups, setMapping } from "../src/groupWrites.ts";
import { type Test, addDirectory, admin, scim, start, stop, userSchema } from "./server.ts";

afterEach(stop);

const groupSchema = "urn:ietf:params:scim:schemas:core:2.0:Group";
const on = new Permissions(() => Promise.resolve(true));

type Directory = Awaited<ReturnType<typeof addDirectory>>;

async function user(test: Test, directory: Directory, email: string): Promise<string> {
  const made = await scim(test, directory, "POST", "/Users", {
    schemas: [userSchema],
    userName: email,
    displayName: email.split("@")[0],
  });
  if (made.statusCode !== 201) throw new Error(made.body);
  return made.json<{ id: string }>().id;
}

async function group(test: Test, directory: Directory, name: string, members: string[]) {
  const made = await scim(test, directory, "POST", "/Groups", {
    schemas: [groupSchema],
    displayName: name,
    members: members.map((value) => ({ value })),
  });
  if (made.statusCode !== 201) throw new Error(made.body);
  return made.json<{ id: string }>().id;
}

/** A custom role of the workspace, as the permissions module keeps one. */
async function role(test: Test, name: string, base: string, settings: object): Promise<string> {
  const id = randomUUID();
  await test.db.query(
    `INSERT INTO custom_roles (id, workspace_id, name, base, settings)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [id, test.workspaceId, name, base, JSON.stringify(settings)],
  );
  return id;
}

const viewer = {
  general: "view",
  atMost: "view",
  teamspaces: "join",
  guests: false,
  shareLinks: false,
  publishing: false,
};

function map(test: Test, groupId: string, body: object) {
  return admin(
    test,
    "PUT",
    `/api/admin/directories/okta/groups/${groupId}/workspaces/${test.workspaceId}`,
    body,
  );
}

/** An LDAP run's or the console's changes, as the directory's, told of to no one. */
const changer = {
  directory: "okta",
  actor: { kind: "directory", id: "okta", name: "okta" } as const,
  origin: fromServer,
  events: new ServerEvents(),
};

describe("a group mapped at a custom role", () => {
  it("gives its members the role beside their own, and is listed with it", async () => {
    const test = await start({ NETHER_ENTERPRISE_PERMISSIONS: "on" });
    const okta = await addDirectory(test, { id: "okta", domains: ["corp.example"] });
    const ada = await user(test, okta, "ada@corp.example");
    const readers = await group(test, okta, "Readers", [ada]);
    const id = await role(test, "Viewer", "member", viewer);

    expect((await map(test, readers, { role: "member", customRole: id })).statusCode).toBe(204);
    const place = await placeOf(test.db, on, ada, test.workspaceId);
    expect(place).toMatchObject({
      role: "member",
      settings: { general: "view", atMost: "view" },
      customRoles: [{ id, name: "Viewer", group: { id: readers, name: "Readers" } }],
    });
    expect(
      test.told.filter((event) => event.action === "group.workspace_set").at(-1),
    ).toMatchObject({
      details: { role: "member", customRole: { from: null, to: { id, name: "Viewer" } } },
    });
    const listed = await admin(test, "GET", "/api/admin/directories/okta/groups");
    expect(listed.json<{ groups: { workspaces: unknown[] }[] }>().groups[0]?.workspaces).toEqual([
      { id: test.workspaceId, name: "Team", role: "member", customRole: { id, name: "Viewer" } },
    ]);
    // The workspaces offered, each with the custom roles a group may give there.
    expect(listed.json<{ workspaces: unknown[] }>().workspaces).toEqual([
      {
        id: test.workspaceId,
        name: "Team",
        customRoles: [{ id, name: "Viewer", base: "member" }],
      },
    ]);

    // The built-in role again.
    expect((await map(test, readers, { role: "member", customRole: null })).statusCode).toBe(204);
    expect((await placeOf(test.db, on, ada, test.workspaceId))?.customRoles).toEqual([]);
    expect(
      test.told.filter((event) => event.action === "group.workspace_set").at(-1),
    ).toMatchObject({
      details: { customRole: { from: { id, name: "Viewer" }, to: null } },
    });
  });

  it("is refused a role of another base or workspace, and while advanced permissions are off", async () => {
    const test = await start({ NETHER_ENTERPRISE_PERMISSIONS: "on" });
    const okta = await addDirectory(test, { id: "okta", domains: ["corp.example"] });
    const readers = await group(test, okta, "Readers", []);
    const id = await role(test, "Viewer", "member", viewer);
    expect((await map(test, readers, { role: "admin", customRole: id })).json()).toMatchObject({
      message: "The role Viewer is based on member: map the group as member.",
    });
    expect(
      (await map(test, readers, { role: "member", customRole: randomUUID() })).statusCode,
    ).toBe(404);
    await stop();

    const off = await start();
    const okta2 = await addDirectory(off, { id: "okta", domains: ["corp.example"] });
    const staff = await group(off, okta2, "Staff", []);
    const kept = await role(off, "Viewer", "member", viewer);
    expect((await map(off, staff, { role: "member", customRole: kept })).json()).toMatchObject({
      message: "Advanced permissions are off on this server: a custom role gives nothing.",
    });
  });

  it("closes its members' connections as it changes, and as they join or leave it", async () => {
    const test = await start({ NETHER_ENTERPRISE_PERMISSIONS: "on" });
    const okta = await addDirectory(test, { id: "okta", domains: ["corp.example"] });
    const ada = await user(test, okta, "ada@corp.example");
    const readers = await group(test, okta, "Readers", [ada]);
    await map(test, readers, { role: "member" });
    const id = await role(test, "Viewer", "member", viewer);

    const closing = await test.db.transaction(async (tx) => {
      const locked = await lockGroup(tx, "okta", readers);
      if (locked === undefined) throw new Error("No group.");
      return setMapping(tx, changer, locked, test.workspaceId, "member", id);
    });
    // Her role is member still, and what it may do changed.
    expect([...closing]).toEqual([ada]);

    // An LDAP run that takes her out of the group says so too.
    const left = await test.db.transaction((tx) => setAccountGroups(tx, changer, ada, new Map()));
    expect(left).toMatchObject({ removed: 1, access: true });
    const back = await test.db.transaction((tx) =>
      setAccountGroups(tx, changer, ada, new Map([[readers, "Readers"]])),
    );
    expect(back).toMatchObject({ added: 1, access: true });
    await map(test, readers, { role: "member", customRole: null });
    const plain = await test.db.transaction((tx) => setAccountGroups(tx, changer, ada, new Map()));
    expect(plain).toMatchObject({ removed: 1, access: false });
  });

  it("is left with those its group placed when its directory is removed", async () => {
    const test = await start({ NETHER_ENTERPRISE_PERMISSIONS: "on" });
    const okta = await addDirectory(test, { id: "okta", domains: ["corp.example"] });
    const ada = await user(test, okta, "ada@corp.example");
    const readers = await group(test, okta, "Readers", [ada]);
    const id = await role(test, "Viewer", "member", viewer);
    await map(test, readers, { role: "member", customRole: id });
    expect((await admin(test, "DELETE", "/api/admin/directories/okta")).statusCode).toBe(204);
    const { rows } = await test.db.query(
      "SELECT role, own_role, custom_role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
      [test.workspaceId, ada],
    );
    expect(rows).toEqual([{ role: "member", own_role: null, custom_role: id }]);
  });
});

describe("a group granted a teamspace (ADR 0089)", () => {
  it("closes its members' connections as an LDAP run moves them, and loses its grants with its place", async () => {
    const test = await start({ NETHER_ENTERPRISE_PERMISSIONS: "on" });
    const okta = await addDirectory(test, { id: "okta", domains: ["corp.example"] });
    const ada = await user(test, okta, "ada@corp.example");
    const readers = await group(test, okta, "Readers", [ada]);
    await map(test, readers, { role: "member" });
    const unit = randomUUID();
    await test.db.query(
      "INSERT INTO units (id, workspace_id, kind, name) VALUES ($1, $2, 'team', 'Design')",
      [unit, test.workspaceId],
    );
    await test.db.query(
      "INSERT INTO unit_group_grants (unit_id, group_id, level) VALUES ($1, $2, 'edit')",
      [unit, readers],
    );
    const left = await test.db.transaction((tx) => setAccountGroups(tx, changer, ada, new Map()));
    expect(left).toMatchObject({ removed: 1, access: true });
    await test.db.transaction((tx) =>
      setAccountGroups(tx, changer, ada, new Map([[readers, "Readers"]])),
    );
    // Its place taken away, with no offer there, its grants go.
    expect(
      (
        await admin(
          test,
          "DELETE",
          `/api/admin/directories/okta/groups/${readers}/workspaces/${test.workspaceId}`,
        )
      ).statusCode,
    ).toBe(204);
    expect((await test.db.query("SELECT 1 FROM unit_group_grants")).rows).toEqual([]);
  });
});
