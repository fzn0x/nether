// Custom roles in the app (ADR 0089): an owner makes one from a built-in
// role in the Members dialog, its settings kept together as the server asks,
// and gives it; and a Viewer's app offers only what its role may do, its
// notes in General only read. The server here is the test's.
import { type Page, expect, test } from "@playwright/test";
import { errorsOf, fakeServer, openSample, pageErrors, violations } from "./helpers.ts";

const ada = { id: "u1", name: "Ada", email: "ada@example.org", instanceAdmin: false };

/** A Viewer, as the server keeps one: General and every level at view, nothing that takes full access. */
const viewerMay = {
  general: "view",
  atMost: "view",
  teamspaces: "join",
  privateSpace: true,
  members: "none",
  guests: false,
  shareLinks: false,
  publishing: false,
  export: false,
  workspace: false,
};

async function command(page: Page, name: string) {
  await page.keyboard.press("Control+p");
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
}

async function signIn(page: Page) {
  await command(page, "servers");
  const servers = page.getByRole("dialog", { name: "Servers" });
  await servers.getByRole("textbox", { name: "Server address" }).fill("nether.test");
  await servers.getByRole("button", { name: "Continue" }).click();
  await servers.getByRole("textbox", { name: "Email address" }).fill("ada@example.org");
  await servers.getByLabel("Password").fill("a long password");
  await servers.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(servers.getByRole("status")).toHaveText("Signed in to nether.test as Ada.");
  await page.keyboard.press("Escape");
}

async function linkVault(page: Page) {
  await command(page, "sync this vault");
  const sync = page.getByRole("dialog", { name: "Sync" });
  await sync.getByRole("button", { name: "Sync this vault" }).click();
  await expect(sync.getByText("This vault syncs with Team on nether.test.")).toBeVisible();
  await page.keyboard.press("Escape");
}

const signInRoutes = {
  "GET /api/sign-in-methods": () =>
    [200, { password: true, emailCode: false, oidc: null }] as const,
  "POST /api/sessions": () => [201, { token: "session-token", expiresAt: "", user: ada }] as const,
  "GET /api/workspaces/w-team/documents": () => [200, { documents: [], more: false }] as const,
};

const held =
  "1 members, 0 groups and 0 open invitations hold the role Viewer: give them another first.";

test("an owner makes a custom role from a built-in one, and gives it", async ({ page }) => {
  const errors = errorsOf(page);
  let people: Record<string, unknown>[] = [
    { ...ada, role: "owner" },
    { id: "u2", name: "Bea", email: "bea@example.org", role: "member" },
  ];
  let roles: Record<string, unknown>[] = [];
  const sent = await fakeServer(page, {
    ...signInRoutes,
    "GET /api/me": () => [
      200,
      {
        user: ada,
        permissions: true,
        workspaces: [{ id: "w-team", name: "Team", role: "owner" }],
      },
    ],
    "GET /api/workspaces/w-team/members": () => [200, { members: people }],
    "GET /api/workspaces/w-team/invitations": () => [200, { invitations: [] }],
    "GET /api/workspaces/w-team/roles": () => [200, { roles }],
    "POST /api/workspaces/w-team/roles": (request) => {
      const body = request.postDataJSON() as Record<string, unknown>;
      roles = [{ id: "r1", ...body, members: 0, groups: 0 }];
      return [201, roles[0]];
    },
    "PATCH /api/workspaces/w-team/members/u2": () => {
      people = people.map((person) =>
        person.id === "u2" ? { ...person, customRole: { id: "r1", name: "Viewer" } } : person,
      );
      roles = roles.map((role) => ({ ...role, members: 1 }));
      return [200, {}];
    },
    "DELETE /api/workspaces/w-team/roles/r1": () => [409, { message: held }],
  });
  await openSample(page);
  await signIn(page);
  await linkVault(page);
  await command(page, "workspace members");
  const dialog = page.getByRole("dialog", { name: "Members of Team" });
  const section = dialog.getByRole("region", { name: "Roles" });
  await expect(section).toContainText("No custom roles yet");

  await section.getByRole("button", { name: "New role" }).click();
  const form = section.getByRole("group", { name: "New role" });
  await form.getByRole("textbox", { name: "Name" }).fill("Viewer");
  await expect(form.getByText("A member while advanced permissions are off.")).toBeVisible();
  // Below full access, what takes it somewhere goes, and General follows At most.
  await form.getByRole("combobox", { name: "At most" }).selectOption("view");
  await expect(form.getByRole("combobox", { name: "General" })).toHaveValue("view");
  await expect(form.getByRole("combobox", { name: "Teamspaces" })).toHaveValue("join");
  const guests = form.getByRole("checkbox", { name: "Invites guests to pages" });
  await expect(guests).not.toBeChecked();
  await expect(guests).toBeDisabled();
  await form.getByRole("checkbox", { name: "Exports notes" }).uncheck();
  expect(await violations(page)).toEqual([]);
  await form.getByRole("button", { name: "Make the role" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Viewer is made.");
  const made = sent.find(
    (request) => request.method() === "POST" && request.url().endsWith("/roles"),
  );
  expect(made?.postDataJSON()).toEqual({
    name: "Viewer",
    base: "member",
    settings: {
      general: "view",
      atMost: "view",
      teamspaces: "join",
      privateSpace: true,
      members: "see",
      guests: false,
      shareLinks: false,
      publishing: false,
      export: false,
      workspace: false,
    },
  });

  const bea = dialog.getByRole("combobox", { name: "Role of Bea" });
  await expect(bea.getByRole("option")).toHaveText([
    "Owner",
    "Admin",
    "Member",
    "Guest",
    "Viewer (Member)",
  ]);
  await bea.selectOption({ label: "Viewer (Member)" });
  await expect(dialog.getByRole("status")).toHaveText("Bea's role is now Viewer (Member).");
  const given = sent.find((request) => request.method() === "PATCH");
  expect(given?.postDataJSON()).toEqual({ role: "member", customRole: "r1" });
  await expect(bea).toHaveValue("member:r1");
  await expect(section).toContainText("Held by 1 members and 0 groups");

  // A role someone holds is not deleted: the server says why.
  await section.getByRole("button", { name: "Delete Viewer" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(held);
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});

test("a Viewer's app offers only what its role may do, and its notes only read", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const sent = await fakeServer(page, {
    ...signInRoutes,
    "GET /api/me": () => [
      200,
      {
        user: ada,
        permissions: true,
        workspaces: [
          {
            id: "w-team",
            name: "Team",
            role: "member",
            may: viewerMay,
            customRoles: [{ id: "r1", name: "Viewer", group: null }],
          },
        ],
      },
    ],
    "GET /api/workspaces/w-team/units": () => [
      200,
      { units: [{ id: "general", kind: "general", level: "view", document: "vault" }] },
    ],
  });
  await openSample(page);
  await signIn(page);
  await linkVault(page);

  // The members list is not asked for, and leaving is still there.
  await command(page, "workspace members");
  const dialog = page.getByRole("dialog", { name: "Members of Team" });
  await expect(dialog).toContainText(
    "Your role in Team sees what is shared with you, not who else is here.",
  );
  await expect(dialog.getByRole("button", { name: "Leave the workspace" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Make an invitation link" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(sent.some((request) => request.url().endsWith("/members"))).toBe(false);

  // No webhooks, and no new teamspace.
  await page.keyboard.press("Control+p");
  await page.keyboard.type("workspace webhooks");
  await expect(page.getByRole("option", { name: /Workspace webhooks/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await command(page, "spaces");
  const spaces = page.getByRole("dialog", { name: "Spaces of Team" });
  await expect(spaces.getByRole("list", { name: "Spaces" })).toBeVisible();
  await expect(spaces.getByRole("textbox", { name: /New teamspace/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // General opens at view: its notes only read.
  await page
    .getByRole("list", { name: "Notes" })
    .getByRole("button", { name: /Welcome/ })
    .click();
  await expect(page.getByRole("textbox", { name: "Welcome, note text" })).toHaveAttribute(
    "contenteditable",
    "false",
  );
  expect(await violations(page)).toEqual([]);
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});
