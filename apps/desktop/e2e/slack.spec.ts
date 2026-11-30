import { type Page, type Route, expect, test } from "@playwright/test";
import { errorsOf, openSample, violations } from "./helpers.ts";

// Nether's Slack plugin (ADR 0090): a user token added in the Connections
// tab, checked by auth.test, which names the workspace; the plugin turned
// on; a message's link previewed as a card of its plugin's plain fields;
// and the card's action putting the message in the link's place as a
// quote callout.

const api = "https://slack.com/api";
const ts = "1763373720.000100";
const link = `https://acme.slack.com/archives/C0123/p${ts.replace(".", "")}`;

/** A file of the sample vault, as the app last wrote it. */
async function fileText(page: Page, path: string): Promise<string> {
  return page.evaluate(async (file) => {
    const preview = (
      globalThis as unknown as {
        netherPreview: { files: { read(path: string): Promise<{ text: string }> } };
      }
    ).netherPreview;
    return (await preview.files.read(file)).text;
  }, path);
}

async function openSettings(page: Page, item: RegExp) {
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: item }).click();
  return page.getByRole("dialog", { name: "Settings" });
}

test("a Slack token previews a message's link and clips it into the note, through the app", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const heard: string[] = [];
  // The preview fetches from the page, which Slack's API must allow; the app's Go fetch needs no CORS.
  const answer = async (route: Route, body: unknown) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization, accept, content-type",
        },
      });
      return;
    }
    heard.push(`${new URL(request.url()).pathname} ${request.headers().authorization ?? "none"}`);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ok: true, ...(body as object) }),
    });
  };
  await page.route(`${api}/auth.test`, (route) =>
    answer(route, { url: "https://acme.slack.com/", team: "Acme", user: "ada" }),
  );
  await page.route(
    (url) => url.href.startsWith(`${api}/conversations.replies?`),
    (route) =>
      answer(route, {
        messages: [{ type: "message", user: "U1", text: "We ship on *Friday*.", ts }],
      }),
  );
  await page.route(
    (url) => url.href.startsWith(`${api}/users.info?`),
    (route) => answer(route, { user: { name: "ada", profile: { real_name: "Ada Lovelace" } } }),
  );
  await page.route(
    (url) => url.href.startsWith(`${api}/conversations.info?`),
    (route) => answer(route, { channel: { id: "C0123", name: "launch" } }),
  );
  const notes = await openSample(page);
  // A link to the message alone on its line, in Ideas.
  await page.evaluate(async (message) => {
    const preview = (
      globalThis as unknown as {
        netherPreview: {
          files: {
            read(path: string): Promise<{ text: string }>;
            edit(path: string, text: string): void;
          };
        };
      }
    ).netherPreview;
    const ideas = await preview.files.read("Projects/Ideas.md");
    preview.files.edit("Projects/Ideas.md", `${ideas.text}\n<${message}>\n\nLater.\n`);
  }, link);

  const settings = await openSettings(page, /^Connections/);
  const tab = settings.getByRole("tabpanel", { name: "Connections" });
  await tab.getByRole("button", { name: "Add a Slack token" }).click();
  await tab.getByLabel("User token", { exact: true }).fill("t0ken");
  expect(await violations(page)).toEqual([]);
  await tab.getByRole("button", { name: "Check and add" }).click();
  await expect(tab.getByRole("status")).toHaveText("Slack (acme) is added.");
  await expect(tab.getByText("Slack at acme.slack.com. As ada.")).toBeVisible();
  await tab.getByRole("button", { name: "Close" }).click();

  const plugins = await openSettings(page, /^Plugins/);
  const pluginTab = plugins.getByRole("tabpanel", { name: "Plugins" });
  await pluginTab.getByRole("checkbox", { name: "Slack" }).check();
  await pluginTab.getByRole("button", { name: "Save" }).click();
  await expect(plugins).toBeHidden();

  await notes.getByRole("button", { name: /Ideas/ }).click();
  const card = page.locator(".bookmark-card");
  await expect(card.locator(".bookmark-title")).toHaveText("Ada Lovelace");
  await expect(card.locator(".bookmark-site")).toHaveText("#launch");
  await expect(card).toContainText("We ship on Friday.");
  expect(await violations(page)).toEqual([]);

  await card.getByRole("button", { name: "Clip into the note" }).click();
  await expect
    .poll(() => fileText(page, "Projects/Ideas.md"))
    .toMatch(
      new RegExp(
        String.raw`> \[!quote\] Ada Lovelace in #launch, \d{4}-\d\d-\d\d \d\d:\d\d\n> We ship on \*\*Friday\*\*\.\n> \[Open in Slack\]\(` +
          link.replace(/[.?]/g, "\\$&") +
          String.raw`\)\n\nLater\.\n`,
      ),
    );
  expect(await fileText(page, "Projects/Ideas.md")).not.toContain(`<${link}>`);
  // Every request carried the token, which the page never held.
  expect(heard.length).toBeGreaterThanOrEqual(4);
  expect(heard.every((each) => each.endsWith("Bearer t0ken"))).toBe(true);
  expect(errors).toEqual([]);
});
