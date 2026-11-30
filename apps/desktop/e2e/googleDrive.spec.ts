import { type Page, type Route, expect, test } from "@playwright/test";
import { errorsOf, openSample, violations } from "./helpers.ts";

// Nether's Google Drive plugin (ADR 0090), on the desktop with no server:
// the person's own Google client connected in the Connections tab, Google
// coming back to the app's loopback address, standing in here, with a code
// exchanged by PKCE and checked by Drive's about; the plugin turned on; a
// Doc's link previewed as a card of its plugin's plain fields; and the
// card's action putting the Doc's Markdown under the link.

const docId = "1aBcDeFgHiJkLmNoPqRsTuVwXyZ";
const docUrl = `https://docs.google.com/document/d/${docId}/edit`;
const drive = "https://www.googleapis.com/drive/v3";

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

/** An ID token shaped as Google's, its claims in its middle part. */
function idToken(): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return [
    part({ alg: "RS256" }),
    part({ email: "ada@example.org", email_verified: true }),
    "c2ln",
  ].join(".");
}

test("a person's own Google client connects Drive, whose Doc previews and copies into the note", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const heard: string[] = [];
  // The preview fetches from the page, which Google's API must allow; the app's Go fetch needs no CORS.
  const answer = async (route: Route, body: string, type = "application/json") => {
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
    const url = new URL(request.url());
    heard.push(`${url.pathname} ${request.headers().authorization ?? "none"}`);
    await route.fulfill({
      status: 200,
      contentType: type,
      headers: { "access-control-allow-origin": "*" },
      body,
    });
  };
  let exchanged: Record<string, string> = {};
  await page.route("https://oauth2.googleapis.com/token", async (route) => {
    exchanged = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ""));
    await answer(
      route,
      JSON.stringify({
        access_token: "t0ken",
        refresh_token: "r3fresh",
        expires_in: 3599,
        id_token: idToken(),
      }),
    );
  });
  await page.route(`${drive}/about?fields=user`, (route) =>
    answer(route, JSON.stringify({ user: { emailAddress: "ada@example.org" } })),
  );
  await page.route(
    (url) => url.href.startsWith(`${drive}/files/${docId}?`),
    (route) =>
      answer(
        route,
        JSON.stringify({
          id: docId,
          name: "Plan",
          mimeType: "application/vnd.google-apps.document",
          modifiedTime: "2026-11-17T09:30:00.000Z",
          owners: [{ displayName: "Ada Lovelace" }],
        }),
      ),
  );
  await page.route(
    (url) => url.href.startsWith(`${drive}/files/${docId}/export?`),
    (route) => answer(route, "# Plan\n\nShip it.\n", "text/markdown"),
  );
  const notes = await openSample(page);
  // Google comes back to the loopback with the state it was sent, as the browser would.
  await page.evaluate(() => {
    let opened = "";
    (
      globalThis as unknown as {
        netherPreview: { loopback: () => unknown };
      }
    ).netherPreview.loopback = () => ({
      redirect: "http://127.0.0.1:43123/back",
      open(url: string) {
        opened = url;
        return Promise.resolve();
      },
      wait: () =>
        Promise.resolve({ code: "c0de", state: new URL(opened).searchParams.get("state") ?? "" }),
      close: () => Promise.resolve(),
    });
  });
  // A link to the Doc alone on its line, in Ideas.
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
    preview.files.edit("Projects/Ideas.md", `${ideas.text}\n<${link}>\n\nLater.\n`);
  }, docUrl);

  const settings = await openSettings(page, /^Connections/);
  const tab = settings.getByRole("tabpanel", { name: "Connections" });
  await tab.getByRole("button", { name: "Connect Google with your own client" }).click();
  await tab.getByLabel("Service").selectOption("google-drive");
  await tab.getByLabel("Client ID").fill("client-1");
  await tab.getByLabel("Client secret").fill("s3cret");
  expect(await violations(page)).toEqual([]);
  await tab.getByRole("button", { name: "Connect with Google" }).click();
  await expect(tab.getByRole("status")).toHaveText("Google Drive (ada@example.org) is added.");
  await expect(tab.getByText("Google Drive. As ada@example.org.")).toBeVisible();
  expect(exchanged).toMatchObject({
    client_id: "client-1",
    client_secret: "s3cret",
    code: "c0de",
    redirect_uri: "http://127.0.0.1:43123/back",
  });
  await tab.getByRole("button", { name: "Close" }).click();

  const plugins = await openSettings(page, /^Plugins/);
  const pluginTab = plugins.getByRole("tabpanel", { name: "Plugins" });
  await pluginTab.getByRole("checkbox", { name: "Google Drive" }).check();
  await pluginTab.getByRole("button", { name: "Save" }).click();
  await expect(plugins).toBeHidden();

  await notes.getByRole("button", { name: /Ideas/ }).click();
  const card = page.locator(".bookmark-card");
  await expect(card.locator(".bookmark-title")).toHaveText("Plan");
  await expect(card.locator(".bookmark-site")).toHaveText("Google Drive");
  await expect(card.locator(".bookmark-facts")).toContainText("Google Doc");
  await expect(card.locator(".bookmark-facts")).toContainText("Ada Lovelace");
  expect(await violations(page)).toEqual([]);

  await card.getByRole("button", { name: "Copy into the note" }).click();
  await expect
    .poll(() => fileText(page, "Projects/Ideas.md"))
    .toContain(`<${docUrl}>\n\n# Plan\n\nShip it.\n\nLater.\n`);
  // Every request to Drive carried the token, which the page never held.
  const toDrive = heard.filter((each) => each.startsWith("/drive/"));
  expect(toDrive.length).toBeGreaterThanOrEqual(3);
  expect(toDrive.every((each) => each.endsWith("Bearer t0ken"))).toBe(true);
  expect(errors).toEqual([]);
});
