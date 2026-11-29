// Groups in the app (ADR 0089): a teamspace granted to groups beside
// people, a person a group reaches marked so, a group given access and
// taken it away; and the Members dialog's groups, the workspace's own made,
// changed and deleted, a directory's shown with how many members are here.
// The server here is the test's.
import { type Page, expect, test } from "@playwright/test";
import { errorsOf, fakeServer, openSample, pageErrors, violations } from "./helpers.ts";

const ada = { id: "u1", name: "Ada", email: "ada@example.org", instanceAdmin: false };
const people = [
  { ...ada, role: "owner" },
  { id: "u2", name: "Bea", email: "bea@example.org", role: "member" },
  { id: "u3", name: "Cal", email: "cal@example.org", role: "member" },
];

async function command(page: Page, name: string) {
  await page.keyboard.press("Control+p");
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
}

/** Signs in to the test's server and syncs the sample vault with its workspace. */
async function linked(page: Page) {
  await openSample(page);
  await command(page, "servers");
  const servers = page.getByRole("dialog", { name: "Servers" });
  await servers.getByRole("textbox", { name: "Server address" }).fill("nether.test");
  await servers.getByRole("button", { name: "Continue" }).click();
  await servers.getByRole("textbox", { name: "Email address" }).fill("ada@example.org");
  await servers.getByLabel("Password").fill("a long password");
  await servers.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(servers.getByRole("status")).toHaveText("Signed in to nether.test as Ada.");
  await page.keyboard.press("Escape");
  await command(page, "sync this vault");
  const sync = page.getByRole("dialog", { name: "Sync" });
  await sync.getByRole("button", { name: "Sync this vault" }).click();
  await expect(sync.getByText("This vault syncs with Team on nether.test.")).toBeVisible();
  await sync.getByRole("button", { name: "Done" }).click();
  await expect(sync).toBeHidden();
}

const engineering = {
  id: "g2",
  name: "Engineering",
  kind: "directory",
  directory: { id: "okta", name: "Okta" },
  role: "member",
  members: 3,
};

const base = {
  "GET /api/sign-in-methods": () =>
    [200, { password: true, emailCode: false, oidc: null }] as const,
  "POST /api/sessions": () => [201, { token: "session-token", expiresAt: "", user: ada }] as const,
  "GET /api/me": () =>
    [
      200,
      { user: ada, permissions: true, workspaces: [{ id: "w", name: "Team", role: "owner" }] },
    ] as const,
  "GET /api/workspaces/w/documents": () => [200, { documents: [], more: false }] as const,
  "GET /api/workspaces/w/members": () => [200, { members: people }] as const,
  "GET /api/workspaces/w/invitations": () => [200, { invitations: [] }] as const,
  "GET /api/workspaces/w/roles": () => [200, { roles: [] }] as const,
};

test("a teamspace is granted to groups beside people, a person a group reaches marked", async ({
  page,
}) => {
  const errors = errorsOf(page);
  let granted: Record<string, unknown>[] = [
    { id: "g1", name: "Writers", kind: "workspace", level: "edit", members: 1, people: ["u2"] },
  ];
  const sent = await fakeServer(page, {
    ...base,
    "GET /api/workspaces/w/units": () => [
      200,
      {
        units: [
          { id: "general", kind: "general", level: "full", document: "vault" },
          { id: "t", kind: "team", level: "full", document: "vault.t", name: "Design" },
        ],
      },
    ],
    "GET /api/workspaces/w/units/t/grants": () => [
      200,
      {
        kind: "team",
        restricted: false,
        grants: [
          { user: "u1", name: "Ada", email: "ada@example.org", level: "full" },
          { user: "u2", name: "Bea", email: "bea@example.org", level: "view" },
        ],
        invitations: [],
      },
    ],
    "GET /api/workspaces/w/units/t/groups": () => [200, { groups: granted }],
    "GET /api/workspaces/w/groups": () => [
      200,
      {
        groups: [
          engineering,
          { id: "g1", name: "Writers", kind: "workspace", directory: null, role: null, members: 1 },
        ],
      },
    ],
    "PUT /api/workspaces/w/units/t/groups/g2": (request) => {
      const { level } = request.postDataJSON() as { level: string };
      granted = [...granted, { ...engineering, level, people: [] }];
      return [200, { group: "g2", level }];
    },
    "DELETE /api/workspaces/w/units/t/groups/g1": () => {
      granted = granted.filter((group) => group.id !== "g1");
      return [204];
    },
  });
  await linked(page);
  await command(page, "spaces");
  const dialog = page.getByRole("dialog", { name: "Spaces of Team" });
  await dialog.getByRole("button", { name: "Manage Design" }).click();
  const people = dialog.getByRole("list", { name: "People with access of their own" });
  await expect(people.getByRole("listitem").filter({ hasText: "Bea" })).toContainText(
    "also through Writers",
  );
  const groups = dialog.getByRole("list", { name: "Groups with access" });
  await expect(groups.getByRole("listitem")).toHaveText([/Writers1 of its members here/]);

  await dialog
    .getByRole("combobox", { name: "Give access to the group" })
    .selectOption({ label: "Engineering, 3 of its members here" });
  await dialog.getByRole("combobox", { name: "Access" }).last().selectOption("view");
  await dialog.getByRole("button", { name: "Give the group access" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Engineering has access: Can view.");
  await expect(groups.getByRole("listitem")).toHaveCount(2);
  const put = sent.find((request) => request.url().endsWith("/units/t/groups/g2"));
  expect(put?.postDataJSON()).toEqual({ level: "view" });
  expect(await violations(page)).toEqual([]);

  await groups.getByRole("button", { name: "Take away Writers's access" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Writers no longer has access here.");
  await expect(people.getByRole("listitem").filter({ hasText: "Bea" })).not.toContainText(
    "also through",
  );
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});

test("the members dialog makes a group of the workspace's own and changes it", async ({ page }) => {
  const errors = errorsOf(page);
  let own: Record<string, unknown>[] = [];
  const sent = await fakeServer(page, {
    ...base,
    "GET /api/workspaces/w/groups": () => [200, { groups: [engineering, ...own] }],
    "POST /api/workspaces/w/groups": (request) => {
      const { name } = request.postDataJSON() as { name: string };
      own = [
        { id: "g1", name, kind: "workspace", directory: null, role: null, members: 0, people: [] },
      ];
      return [201, { id: "g1", name, kind: "workspace", people: [] }];
    },
    "PUT /api/workspaces/w/groups/g1/members/u2": () => {
      own = own.map((group) => ({ ...group, members: 1, people: ["u2"] }));
      return [200, { group: "g1", user: "u2" }];
    },
    "DELETE /api/workspaces/w/groups/g1/members/u2": () => {
      own = own.map((group) => ({ ...group, members: 0, people: [] }));
      return [204];
    },
    "PATCH /api/workspaces/w/groups/g1": (request) => {
      const { name } = request.postDataJSON() as { name: string };
      own = own.map((group) => ({ ...group, name }));
      return [200, { id: "g1", name }];
    },
    "DELETE /api/workspaces/w/groups/g1": () => {
      own = [];
      return [204];
    },
  });
  await linked(page);
  await command(page, "workspace members");
  const dialog = page.getByRole("dialog", { name: "Members of Team" });
  const section = dialog.getByRole("region", { name: "Groups" });
  await expect(section.getByRole("list", { name: "Groups" })).toContainText(
    "From Okta, placing its members here as Member; 3 of them here",
  );
  await section.getByRole("textbox", { name: "New group" }).fill("Writers");
  await section.getByRole("button", { name: "Make the group" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Writers is made.");

  await section.getByRole("button", { name: "Manage Writers" }).click();
  const managed = section.getByRole("region", { name: "Writers" });
  await managed.getByRole("combobox", { name: "Add a member" }).selectOption({ label: "Bea" });
  await managed.getByRole("button", { name: "Add to Writers" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Bea is in Writers now.");
  const members = managed.getByRole("list", { name: "Members of Writers" });
  await expect(members.getByRole("listitem")).toHaveCount(1);
  expect(await violations(page)).toEqual([]);
  await members.getByRole("button", { name: "Take Bea out of Writers" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Bea is no longer in Writers.");

  await managed.getByRole("textbox", { name: "Its name" }).fill("Editors");
  await managed.getByRole("button", { name: "Rename" }).click();
  await expect(dialog.getByRole("status")).toHaveText("The group is Editors now.");
  await section.getByRole("button", { name: "Delete Editors" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Editors is deleted, with its access.");
  const made = sent.find(
    (request) => request.method() === "POST" && request.url().endsWith("/groups"),
  );
  expect(made?.postDataJSON()).toEqual({ name: "Writers", members: [] });
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});
