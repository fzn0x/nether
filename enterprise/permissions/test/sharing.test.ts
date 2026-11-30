// Sharing within a workspace's domains (ADR 0089): its owners' domains,
// and an instance admin's for every workspace or one set apart, which hold
// over theirs; while it has domains, invitations name an address at them,
// accepting takes one, a grant goes to one, groups reach only their
// members at them, and links open only for a proved address at them,
// links for anyone paused; what was given stays, and Remove those outside
// takes it; and nothing of it while the feature is off.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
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
const folders: string[] = [];

afterEach(async () => {
  await running?.close();
  running = undefined;
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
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
  // A web app, which is what opens links.
  const web = await mkdtemp(joinPath(tmpdir(), "nether-sharing-"));
  folders.push(web);
  await mkdir(joinPath(web, "web"));
  await writeFile(joinPath(web, "web", "index.html"), "<!doctype html><title>Nether</title>");
  const server = await startServer({
    env: { ...env, NETHER_WEB_APP: joinPath(web, "web") },
    enterpriseModules: [permissionsModule, listening],
  });
  running = { ...server, ...(await setUp(server)), told };
  return running;
}

const owner = (test: Test): Person => ({ token: test.token, id: test.userId });

function call(
  test: Test,
  person: Person | undefined,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  payload?: object,
): Promise<LightMyRequestResponse> {
  return test.server.inject({
    method,
    url: path.startsWith("/api/") ? path : `/api/workspaces/${test.workspaceId}${path}`,
    headers: person === undefined ? {} : bearer(person.token),
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Someone who accepts an invitation, at an address of their own. */
async function join(test: Test, email: string, named = false): Promise<Person> {
  const invited = await call(test, owner(test), "POST", "/invitations", {
    role: "member",
    ...(named ? { email } : {}),
  });
  if (invited.statusCode !== 201) throw new Error(invited.body);
  const accepted = await test.server.inject({
    method: "POST",
    url: "/api/invitations/accept",
    payload: {
      token: invited.json<{ token: string }>().token,
      name: email.split("@")[0],
      email,
      password: `${email} long password`,
    },
  });
  if (accepted.statusCode !== 201) throw new Error(accepted.body);
  const body = accepted.json<{ token: string; user: { id: string } }>();
  return { token: body.token, id: body.user.id };
}

function share(test: Test, domains: string[], by = owner(test)) {
  return call(test, by, "PUT", "/sharing", { domains });
}

function told(test: Test, action: string): ServerEvent[] {
  return test.told.filter((event) => event.action === action);
}

async function sharedPage(test: Test): Promise<string> {
  const shared = await call(test, owner(test), "POST", "/pages", { note: randomUUID() });
  return shared.json<{ id: string }>().id;
}

describe("a workspace's sharing domains", () => {
  it("are its owners' to set, keep invitations and grants to addresses at them, and say who is outside", async () => {
    const test = await start();
    const bea = await join(test, "bea@example.org");
    const otto = await join(test, "otto@outside.example");
    expect((await share(test, ["Example.org", "example.org"])).json()).toEqual({
      domains: ["example.org"],
    });
    expect(told(test, "sharing.domains_changed").at(-1)).toMatchObject({
      workspace: test.workspaceId,
      details: { by: "owners", from: [], to: ["example.org"] },
    });
    // Only an owner sets them, and only email domains.
    expect((await share(test, ["example.org"], bea)).statusCode).toBe(403);
    expect((await share(test, ["not a domain"])).json()).toMatchObject({
      message: "not a domain is not an email domain.",
    });
    const sharing = await call(test, owner(test), "GET", "/sharing");
    expect(sharing.json()).toMatchObject({
      domains: ["example.org"],
      holds: ["example.org"],
      setBy: "owners",
      outside: [{ id: otto.id, email: "otto@outside.example", role: "member", own: true }],
    });

    // An invitation names an address at them.
    const unnamed = await call(test, owner(test), "POST", "/invitations", { role: "member" });
    expect(unnamed.statusCode).toBe(403);
    expect(unnamed.json<{ message: string }>().message).toMatch(
      /^This workspace shares only with addresses at example.org\./,
    );
    expect(
      (
        await call(test, owner(test), "POST", "/invitations", {
          role: "member",
          email: "ann@elsewhere.example",
        })
      ).statusCode,
    ).toBe(403);
    expect(told(test, "invitation.created").at(-1)).toMatchObject({
      outcome: "failure",
      reason: "outside_domains",
    });
    const cal = await join(test, "cal@example.org", true);
    // The invitation named Cal's address, which is proved so.
    const { rows } = await test.db.query(
      "SELECT email_proved_at IS NOT NULL AS proved FROM users WHERE id = $1",
      [cal.id],
    );
    expect(rows).toEqual([{ proved: true }]);

    // A grant goes to an address at them; what Otto had stays.
    const page = await sharedPage(test);
    expect(
      (await call(test, owner(test), "PUT", `/units/${page}/grants/${otto.id}`, { level: "view" }))
        .statusCode,
    ).toBe(403);
    expect(told(test, "grant.set").at(-1)).toMatchObject({
      outcome: "failure",
      reason: "outside_domains",
    });
    expect(
      (await call(test, owner(test), "PUT", `/units/${page}/grants/${bea.id}`, { level: "view" }))
        .statusCode,
    ).toBe(200);
    expect((await call(test, otto, "GET", "/units")).statusCode).toBe(200);

    // The apps learn the domains from /api/me.
    const me = await call(test, bea, "GET", "/api/me");
    expect(me.json<{ workspaces: { sharingDomains: unknown }[] }>().workspaces[0]).toMatchObject({
      sharingDomains: ["example.org"],
    });
  });

  it("refuse an invitation made before them that names no address, or an address outside", async () => {
    const test = await start();
    const open = await call(test, owner(test), "POST", "/invitations", { role: "member" });
    const token = open.json<{ token: string }>().token;
    await share(test, ["example.org"]);
    const accepted = await test.server.inject({
      method: "POST",
      url: "/api/invitations/accept",
      payload: { token, name: "Dee", email: "dee@example.org", password: "Dee's long password" },
    });
    expect(accepted.statusCode).toBe(403);
    expect(accepted.json<{ message: string }>().message).toMatch(/ask for a new one\.$/);
    expect(told(test, "invitation.accepted").at(-1)).toMatchObject({
      outcome: "failure",
      reason: "outside_domains",
    });
    // No account was kept for the refusal.
    const { rows } = await test.db.query("SELECT 1 FROM users WHERE email_key = $1", [
      "dee@example.org",
    ]);
    expect(rows).toEqual([]);
  });

  it("let groups reach only their members at them, settled again as they change", async () => {
    const test = await start();
    const bea = await join(test, "bea@example.org");
    await test.db.query("INSERT INTO directories (id, kind, name) VALUES ('okta', 'scim', 'Okta')");
    const outsider = randomUUID();
    await test.db.query(
      "INSERT INTO users (id, email, email_key, name) VALUES ($1, 'oz@outside.example', 'oz@outside.example', 'Oz')",
      [outsider],
    );
    const staff = randomUUID();
    await test.db.query(
      "INSERT INTO groups (id, directory_id, name) VALUES ($1, 'okta', 'Staff')",
      [staff],
    );
    for (const user of [bea.id, outsider]) {
      await test.db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)", [
        staff,
        user,
      ]);
    }
    await test.db.query(
      "INSERT INTO group_workspaces (group_id, workspace_id, role) VALUES ($1, $2, 'member')",
      [staff, test.workspaceId],
    );
    await test.db.query(
      "INSERT INTO memberships (workspace_id, user_id, role, own_role) VALUES ($1, $2, 'member', 'none')",
      [test.workspaceId, outsider],
    );
    const design = await call(test, owner(test), "POST", "/teamspaces", { name: "Design" });
    const unit = design.json<{ id: string }>().id;
    await call(test, owner(test), "PUT", `/units/${unit}/groups/${staff}`, { level: "edit" });

    await share(test, ["example.org"]);
    // Oz, placed by the group alone and outside the domains, leaves; Bea keeps the grant.
    const { rows } = await test.db.query(
      "SELECT 1 FROM memberships WHERE workspace_id = $1 AND user_id = $2",
      [test.workspaceId, outsider],
    );
    expect(rows).toEqual([]);
    const units = await call(test, bea, "GET", "/units");
    expect(units.json<{ units: { id: string; level: string }[] }>().units).toContainEqual(
      expect.objectContaining({ id: unit, level: "edit" }),
    );
    // Taken away, the group places Oz again.
    await share(test, []);
    const { rows: back } = await test.db.query(
      "SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
      [test.workspaceId, outsider],
    );
    expect(back).toEqual([{ role: "member" }]);
  });

  it("open links only for a proved address at them, links for anyone paused", async () => {
    const test = await start();
    const page = await sharedPage(test);
    const made = await call(test, owner(test), "POST", `/units/${page}/links`, { level: "view" });
    const before = new URL(made.json<{ url: string }>().url).hash.slice(1);
    const open = (token: string, person?: Person) =>
      call(test, person, "POST", "/api/links/open", { token });
    expect((await open(before)).statusCode).toBe(200);

    await share(test, ["example.org"]);
    const listed = await call(test, owner(test), "GET", `/units/${page}/links`);
    expect(listed.json()).toMatchObject({
      links: [{ audience: "anyone", paused: true }],
      domains: ["example.org"],
    });
    expect((await open(before)).json()).toMatchObject({
      message:
        "This link is paused: its workspace now shares only within its domains. Ask for a new link.",
      reason: "paused",
      domains: ["example.org"],
    });
    const forDomains = await call(test, owner(test), "POST", `/units/${page}/links`, {
      level: "view",
    });
    expect(forDomains.json()).toMatchObject({ audience: "domains", paused: false });
    const token = new URL(forDomains.json<{ url: string }>().url).hash.slice(1);

    // Anonymous, unproved, outside: refused, each told why; the page is told to sign in.
    const anyone = await open(token);
    expect(anyone.statusCode).toBe(401);
    expect(anyone.json()).toMatchObject({
      reason: "sign_in_needed",
      signIn: true,
      domains: ["example.org"],
    });
    const bea = await join(test, "bea@example.org", true);
    await test.db.query("UPDATE users SET email_proved_at = NULL WHERE id = $1", [bea.id]);
    const unproved = await open(token, bea);
    expect(unproved.statusCode).toBe(403);
    expect(unproved.json()).toMatchObject({
      reason: "address_not_proved",
      domains: ["example.org"],
    });
    expect(told(test, "share_link.opened").at(-1)).toMatchObject({
      outcome: "failure",
      reason: "address_not_proved",
      actor: { kind: "account", id: bea.id },
    });
    await share(test, ["example.org", "outside.example"]);
    const otto = await join(test, "otto@outside.example", true);
    await share(test, ["example.org"]);
    expect((await open(token, otto)).json()).toMatchObject({
      message: "This workspace shares only with addresses at example.org.",
      reason: "outside_domains",
      domains: ["example.org"],
    });

    // Proved, at the domains: the visit is Bea's.
    await test.db.query("UPDATE users SET email_proved_at = now() WHERE id = $1", [bea.id]);
    const opened = await open(token, bea);
    expect(opened.statusCode).toBe(200);
    // The visit is Bea's, and its page names her.
    expect(opened.json()).toMatchObject({ visitor: { id: bea.id, name: "bea" } });
    const visited = told(test, "share_link.opened").at(-1);
    expect(visited?.outcome).toBeUndefined();
    expect(visited).toMatchObject({
      actor: { kind: "account", id: bea.id },
      details: { level: "view" },
    });
    expect(visited?.details).toHaveProperty("link");
    const cookie = String(opened.headers["set-cookie"]).split(";")[0] ?? "";
    const visit = () =>
      test.server.inject({ method: "GET", url: "/api/links/visit", headers: { cookie } });
    expect((await visit()).statusCode).toBe(200);
    // Deactivated, the visit ends.
    await test.db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [bea.id]);
    expect((await visit()).statusCode).toBe(403);

    // The domains taken away, links for anyone open again; a link for the
    // domains stays a signed-in account's, any one, never anyone's.
    await share(test, []);
    expect((await open(before)).statusCode).toBe(200);
    const anonymous = await open(token);
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({
      message: "Sign in to open this link.",
      signIn: true,
      domains: null,
    });
    expect(told(test, "share_link.opened").at(-1)).toMatchObject({
      outcome: "failure",
      reason: "sign_in_needed",
    });
    expect((await open(token, otto)).statusCode).toBe(200);
    expect(told(test, "share_link.opened").at(-1)).toMatchObject({
      actor: { kind: "account", id: otto.id },
    });
  });

  it("let owners remove those outside them whose place is their own, keeping an owner", async () => {
    const test = await start();
    const bea = await join(test, "bea@example.org");
    const otto = await join(test, "otto@outside.example");
    // The setup's owner, Ada, is at example.org.
    expect((await call(test, owner(test), "POST", "/sharing/remove-outside")).statusCode).toBe(409);
    await share(test, ["example.org"]);
    expect((await call(test, owner(test), "POST", "/sharing/remove-outside")).json()).toEqual({
      removed: 1,
    });
    expect(told(test, "member.removed").at(-1)).toMatchObject({
      target: { type: "account", id: otto.id },
      details: { via: "domains" },
    });
    const members = await call(test, owner(test), "GET", "/members");
    expect(members.json<{ members: { id: string }[] }>().members.map((each) => each.id)).toEqual(
      expect.arrayContaining([test.userId, bea.id]),
    );
    expect((await call(test, otto, "GET", "/units")).statusCode).toBe(404);
  });

  it("are an instance admin's for every workspace or one set apart, over its owners'", async () => {
    const test = await start();
    const every = await call(test, owner(test), "PUT", "/api/admin/sharing", {
      domains: ["corp.example"],
    });
    expect(every.json()).toEqual({ every: ["corp.example"] });
    expect(told(test, "sharing.domains_changed").at(-1)).toMatchObject({
      details: { by: "instance", scope: "every", from: [], to: ["corp.example"] },
    });
    expect((await call(test, owner(test), "GET", "/sharing")).json()).toMatchObject({
      holds: ["corp.example"],
      setBy: "every",
    });
    expect((await share(test, ["example.org"])).statusCode).toBe(409);
    // Set apart with none, it shares with anyone.
    const path = `/api/admin/sharing/workspaces/${test.workspaceId}`;
    expect((await call(test, owner(test), "PUT", path, { domains: [] })).statusCode).toBe(200);
    expect((await call(test, owner(test), "GET", "/sharing")).json()).toMatchObject({
      holds: null,
      setBy: "instance",
    });
    expect((await call(test, owner(test), "GET", "/api/admin/sharing")).json()).toMatchObject({
      every: ["corp.example"],
      apart: [{ workspace: { id: test.workspaceId, name: "Team" }, domains: [] }],
      workspaces: [{ id: test.workspaceId, name: "Team" }],
    });
    expect((await call(test, owner(test), "DELETE", path)).statusCode).toBe(204);
    expect((await call(test, owner(test), "DELETE", path)).statusCode).toBe(404);
    expect((await call(test, owner(test), "GET", "/sharing")).json()).toMatchObject({
      holds: ["corp.example"],
    });
    const bea = await join(test, "bea@corp.example", true);
    expect((await call(test, bea, "GET", "/api/admin/sharing")).statusCode).toBe(403);
  });
});

describe("sharing domains while advanced permissions are off", () => {
  it("restrict nothing, and their routes are not there", async () => {
    const test = await start({});
    await test.db.query(
      "INSERT INTO workspace_sharing (workspace_id, owner_domains) VALUES ($1, '{example.org}')",
      [test.workspaceId],
    );
    expect(
      (await call(test, owner(test), "POST", "/invitations", { role: "member" })).statusCode,
    ).toBe(201);
    expect((await call(test, owner(test), "GET", "/sharing")).statusCode).toBe(404);
    const me = await call(test, owner(test), "GET", "/api/me");
    expect(me.json<{ workspaces: { sharingDomains: unknown }[] }>().workspaces[0]).toMatchObject({
      sharingDomains: null,
    });
  });
});
