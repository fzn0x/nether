// Sharing within a workspace's domains, in the app (ADR 0089): its owners
// set the domains in the Members dialog, which marks those outside them,
// refuses an invitation outside them before sending it, and removes those
// outside; the Share dialog refuses access and guests outside them, and
// lists its links for the domains and its links for anyone, paused. The
// server here is the test's.
import { type Page, expect, test } from "@playwright/test";
import { errorsOf, fakeServer, openSample, pageErrors, violations } from "./helpers.ts";

const ada = { id: "u1", name: "Ada", email: "ada@example.org", instanceAdmin: false };
const bea = { id: "u2", name: "Bea", email: "bea@example.org", role: "member" };
const otto = { id: "u3", name: "Otto", email: "otto@outside.example", role: "member" };
const cal = { id: "u4", name: "Cal", email: "cal@elsewhere.example", role: "member" };

async function command(page: Page, name: string) {
  await page.keyboard.press("Control+p");
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
}

/** Signs in to the test's server and syncs the sample vault with its workspace. */
async function linked(page: Page) {
  const notes = await openSample(page);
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
  return notes;
}

/** The server's routes every test here answers, the workspace sharing within `domains`. */
function base(domains: readonly string[] | null) {
  return {
    "GET /api/sign-in-methods": () =>
      [200, { password: true, emailCode: false, oidc: null }] as const,
    "POST /api/sessions": () =>
      [201, { token: "session-token", expiresAt: "", user: ada }] as const,
    "GET /api/me": () =>
      [
        200,
        {
          user: ada,
          permissions: true,
          workspaces: [{ id: "w", name: "Team", role: "owner", sharingDomains: domains }],
        },
      ] as const,
    "GET /api/workspaces/w/documents": () => [200, { documents: [], more: false }] as const,
    "GET /api/workspaces/w/invitations": () => [200, { invitations: [] }] as const,
    "GET /api/workspaces/w/roles": () => [200, { roles: [] }] as const,
    "GET /api/workspaces/w/groups": () => [200, { groups: [] }] as const,
  };
}

test("an owner sets the sharing domains, those outside marked, refused and removed", async ({
  page,
}) => {
  const errors = errorsOf(page);
  let people = [{ ...ada, role: "owner" }, bea, otto];
  let owners: string[] = [];
  const sharing = () => {
    const holds = owners.length === 0 ? null : owners;
    const outside =
      holds === null
        ? []
        : people
            .filter((person) => !holds.includes(person.email.split("@")[1] ?? ""))
            .map((person) => ({ ...person, own: true }));
    return {
      domains: owners,
      holds,
      setBy: owners.length === 0 ? null : "owners",
      outside,
      offered: ["example.org"],
    };
  };
  const sent = await fakeServer(page, {
    ...base(null),
    "GET /api/workspaces/w/members": () => [200, { members: people }],
    "GET /api/workspaces/w/sharing": () => [200, sharing()],
    "PUT /api/workspaces/w/sharing": (request) => {
      ({ domains: owners } = request.postDataJSON() as { domains: string[] });
      return [200, { domains: owners }];
    },
    "POST /api/workspaces/w/sharing/remove-outside": () => {
      const gone = sharing().outside.length;
      people = people.filter((person) => !sharing().outside.some((out) => out.id === person.id));
      return [200, { removed: gone }];
    },
  });
  await linked(page);
  await command(page, "workspace members");
  const dialog = page.getByRole("dialog", { name: "Members of Team" });
  const section = dialog.getByRole("region", { name: "Sharing" });
  const field = section.getByRole("textbox", { name: "Share only with addresses at" });
  await expect(field).toHaveAccessibleDescription(
    "Domains between commas; this server's are example.org. Leave it empty to share with anyone.",
  );
  await field.fill("Example.org, @example.org");
  await section.getByRole("button", { name: "Save the domains" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "The workspace shares only with addresses at example.org now. Links for anyone are paused.",
  );
  const put = sent.find((request) => request.method() === "PUT");
  expect(put?.postDataJSON()).toEqual({ domains: ["example.org"] });
  await expect(field).toHaveValue("example.org");
  await expect(section).toContainText("Published sites stay public");

  // Otto is outside: marked in the list, and listed under Sharing.
  const list = dialog.getByRole("list", { name: "Members" });
  await expect(list.getByRole("listitem").filter({ hasText: "Otto" })).toContainText(
    "outside the sharing domains",
  );
  await expect(list.getByRole("listitem").filter({ hasText: "Bea" })).not.toContainText(
    "outside the sharing domains",
  );
  await expect(section.getByRole("list", { name: "Outside the domains" })).toHaveText([
    /Ottootto@outside\.example/,
  ]);
  expect(await violations(page)).toEqual([]);

  // An invitation names an address at the domains, refused here before it is sent.
  const invite = dialog.getByRole("group", { name: "Invite someone" });
  await invite.getByRole("button", { name: "Make an invitation link" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "This workspace shares only with addresses at example.org: name the address the invitation is for.",
  );
  await invite.getByRole("textbox", { name: "Email address" }).fill("dee@outside.example");
  await invite.getByRole("button", { name: "Make an invitation link" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "This workspace shares only with addresses at example.org.",
  );
  expect(
    sent.some((request) => request.method() === "POST" && request.url().endsWith("/invitations")),
  ).toBe(false);

  // Removed, with a word first.
  await section.getByRole("button", { name: "Remove those outside" }).click();
  const sure = section.getByRole("group", { name: /^Remove everyone outside the domains/ });
  await sure.getByRole("button", { name: "Remove those outside" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Removed from the workspace, outside the domains: 1.",
  );
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(section.getByRole("list", { name: "Outside the domains" })).toBeHidden();
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});

test("an instance admin's domains hold over the owners', who are told so", async ({ page }) => {
  const errors = errorsOf(page);
  await fakeServer(page, {
    ...base(["corp.example"]),
    "GET /api/workspaces/w/members": () => [200, { members: [{ ...ada, role: "owner" }] }],
    "GET /api/workspaces/w/sharing": () => [
      200,
      { domains: [], holds: ["corp.example"], setBy: "every", outside: [], offered: [] },
    ],
  });
  await linked(page);
  await command(page, "workspace members");
  const dialog = page.getByRole("dialog", { name: "Members of Team" });
  const section = dialog.getByRole("region", { name: "Sharing" });
  await expect(section).toContainText(
    "An instance admin has every workspace share only with addresses at corp.example.",
  );
  await expect(section.getByRole("textbox")).toHaveCount(0);
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});

test("the share dialog refuses access outside the domains, and lists its links for them", async ({
  page,
}) => {
  const errors = errorsOf(page);
  let root: string | undefined;
  const sent = await fakeServer(page, {
    ...base(["example.org"]),
    "GET /api/workspaces/w/members": () => [
      200,
      { members: [{ ...ada, role: "owner" }, otto, cal] },
    ],
    "GET /api/workspaces/w/units": () => [
      200,
      {
        units: [
          { id: "general", kind: "general", level: "full", document: "vault" },
          ...(root === undefined
            ? []
            : [
                {
                  id: "p",
                  kind: "page",
                  level: "full",
                  document: "vault.p",
                  rootNote: root,
                  restricted: false,
                },
              ]),
        ],
      },
    ],
    "POST /api/workspaces/w/pages": (request) => {
      ({ note: root } = request.postDataJSON() as { note: string });
      return [201, { id: "p" }];
    },
    "GET /api/workspaces/w/units/p/grants": () => [
      200,
      {
        kind: "page",
        restricted: false,
        grants: [
          { user: "u1", name: "Ada", email: "ada@example.org", level: "full" },
          { user: "u3", name: "Otto", email: "otto@outside.example", level: "view" },
        ],
        invitations: [],
      },
    ],
    "GET /api/workspaces/w/units/p/groups": () => [200, { groups: [] }],
    "GET /api/workspaces/w/sites": () => [200, { publishing: true, sites: [] }],
    "GET /api/workspaces/w/units/p/links": () => [
      200,
      {
        links: [
          {
            id: "l1",
            url: "https://nether.test/s#nether_link_a",
            level: "view",
            password: false,
            expiresAt: null,
            createdBy: "u1",
            audience: "anyone",
            paused: true,
          },
          {
            id: "l2",
            url: "https://nether.test/s#nether_link_b",
            level: "comment",
            password: false,
            expiresAt: null,
            createdBy: "u1",
            audience: "domains",
            paused: false,
          },
        ],
        policy: "on",
        domains: ["example.org"],
      },
    ],
  });
  const notes = await linked(page);
  await notes.getByRole("button", { name: /Welcome/ }).click();
  await command(page, "Share this page");
  const share = page.getByRole("dialog", { name: "Share Welcome" });
  await share.getByRole("button", { name: "Share it on its own, with its subpages" }).click();
  await expect(share.getByRole("status")).toHaveText("Welcome is shared on its own.");

  // Otto, given access before the domains, is marked; Cal is offered as outside, and refused.
  const people = share.getByRole("list", { name: "People with access of their own" });
  await expect(people.getByRole("listitem").filter({ hasText: "Otto" })).toContainText(
    "outside the sharing domains",
  );
  const who = share.getByRole("combobox", { name: "Give access to" });
  await expect(who.getByRole("option")).toHaveText(["Cal (outside the sharing domains)"]);
  await share.getByRole("button", { name: "Give access", exact: true }).click();
  await expect(share.getByRole("alert")).toHaveText(
    "This workspace shares only with addresses at example.org.",
  );
  // A guest needs an address at the domains.
  await share.getByRole("button", { name: "Invite a guest" }).click();
  await expect(share.getByRole("alert")).toHaveText(
    "This workspace shares only with addresses at example.org: name the address the invitation is for.",
  );
  expect(
    sent.some(
      (request) =>
        (request.method() === "PUT" && request.url().includes("/grants/")) ||
        (request.method() === "POST" && request.url().endsWith("/invitations")),
    ),
  ).toBe(false);

  // A new link opens for people signed in at the domains; one for anyone is paused.
  const links = share.getByRole("region", { name: "Anyone with the link" });
  await expect(links).toContainText(
    "This workspace shares only with addresses at example.org: a new link opens for people signed in at them.",
  );
  const listed = links.getByRole("listitem");
  await expect(listed.first()).toContainText(
    "Paused while the workspace shares only within its domains: it opens nothing.",
  );
  await expect(listed.nth(1)).toContainText("Only for people signed in.");
  await expect(listed.nth(1)).not.toContainText("Paused");
  expect(await violations(page)).toEqual([]);
  expect(pageErrors(errors).filter((error) => !error.includes("WebSocket"))).toEqual([]);
});
