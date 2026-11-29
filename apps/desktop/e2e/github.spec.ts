import { type Page, type Route, expect, test } from "@playwright/test";
import { errorsOf, openSample, violations } from "./helpers.ts";

// Nether's GitHub plugin (ADR 0090): a token added in the Connections tab,
// checked by GET /user, the plugin turned on, a link to an issue previewed
// as a card of its plugin's plain fields, a `github` block's issues as a
// table of links, and the card's action writing a line into the note.

const api = "https://api.github.com";
const issueUrl = "https://github.com/octocat/Hello-World/issues/1347";

/** An issue, as GitHub's REST API gives one. */
const issue = {
  number: 1347,
  state: "open",
  title: "Found a bug",
  html_url: issueUrl,
  repository_url: `${api}/repos/octocat/Hello-World`,
  user: { login: "octocat" },
  labels: [{ name: "bug" }],
  assignees: [],
  updated_at: "2011-04-22T13:33:48Z",
};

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

test("a GitHub token previews an issue's link and lists a repository's issues, through the app", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const heard: string[] = [];
  // The preview fetches from the page, which GitHub's API must allow; the app's Go fetch needs no CORS.
  const answer = async (route: Route, body: unknown) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization, accept, x-github-api-version, user-agent",
        },
      });
      return;
    }
    heard.push(`${new URL(request.url()).pathname} ${request.headers().authorization ?? "none"}`);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(body),
    });
  };
  await page.route(`${api}/user`, (route) => answer(route, { login: "octocat" }));
  await page.route(`${api}/repos/octocat/Hello-World/issues?*`, (route) => answer(route, [issue]));
  await page.route(`${api}/repos/octocat/Hello-World/issues/1347`, (route) => answer(route, issue));
  const notes = await openSample(page);
  // A link to the issue alone on its line, and a block of the repository's issues, in Ideas.
  await page.evaluate(async (link) => {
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
    preview.files.edit(
      "Projects/Ideas.md",
      `${ideas.text}\n<${link}>\n\n\`\`\`github\nrepo: octocat/Hello-World\n\`\`\`\n`,
    );
  }, issueUrl);

  const settings = await openSettings(page, /^Connections/);
  const tab = settings.getByRole("tabpanel", { name: "Connections" });
  await tab.getByRole("button", { name: "Add a GitHub token" }).click();
  await tab.getByLabel("Token", { exact: true }).fill("t0ken");
  expect(await violations(page)).toEqual([]);
  await tab.getByRole("button", { name: "Check and add" }).click();
  await expect(tab.getByRole("status")).toHaveText("GitHub (octocat) is added.");
  await expect(tab.getByText("GitHub at github.com. As octocat.")).toBeVisible();
  await tab.getByRole("button", { name: "Close" }).click();

  const plugins = await openSettings(page, /^Plugins/);
  const pluginTab = plugins.getByRole("tabpanel", { name: "Plugins" });
  await pluginTab.getByRole("checkbox", { name: "GitHub" }).check();
  await pluginTab.getByRole("button", { name: "Save" }).click();
  await expect(plugins).toBeHidden();

  await notes.getByRole("button", { name: /Ideas/ }).click();
  // The card is the plugin's fields, which the app draws.
  const card = page.locator(".bookmark-card");
  await expect(card.locator(".bookmark-title")).toHaveText("#1347 Found a bug");
  await expect(card.locator(".bookmark-site")).toHaveText("octocat/Hello-World");
  await expect(card.locator(".bookmark-state")).toHaveText("open");
  await expect(card.locator(".bookmark-facts")).toContainText("Author");
  // The block's table, each issue a link to its page, kept by the cleaning for the connection's host.
  const table = page.locator('.code-output[data-language="github"]');
  await expect(table.getByRole("link", { name: "#1347" })).toHaveAttribute("href", issueUrl);
  await expect(table.getByRole("cell", { name: "bug", exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await card.getByRole("button", { name: "Copy into the note" }).click();
  await expect
    .poll(() => fileText(page, "Projects/Ideas.md"))
    .toContain(`- [octocat/Hello-World#1347](${issueUrl}) Found a bug (open)\n`);
  // Every request carried the token, which the page never held.
  expect(heard.length).toBeGreaterThanOrEqual(3);
  expect(heard.every((each) => each.endsWith("Bearer t0ken"))).toBe(true);
  expect(errors).toEqual([]);
});
