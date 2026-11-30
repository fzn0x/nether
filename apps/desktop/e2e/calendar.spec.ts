import { type Page, type Route, expect, test } from "@playwright/test";
import { errorsOf, openSample, violations } from "./helpers.ts";

// Nether's calendar (ADR 0090): an ICS feed added in the Connections tab,
// the calendar turned on in the Plugins tab, its events beside a note,
// drawn by the plugin running apart in the sandbox, and added to the note;
// and a CalDAV account whose calendars are at another host, which the
// person allows.

const feed = "https://calendar.example.test/private-abc123/basic.ics";

/** A day of the device's calendar as an ICS date, as `20261117`. */
function icsDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, at) => String(part).padStart(at === 0 ? 4 : 2, "0"))
    .join("");
}

/** A feed with a floating standup today, at 10:00 where the device is, and one tomorrow. */
function calendar(): string {
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:standup@example.test",
    `DTSTART:${icsDay(today)}T100000`,
    `DTEND:${icsDay(today)}T103000`,
    "SUMMARY:Standup",
    "LOCATION:Room 2",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:review@example.test",
    `DTSTART:${icsDay(tomorrow)}T140000`,
    `DTEND:${icsDay(tomorrow)}T150000`,
    "SUMMARY:Review",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/** A file of the sample vault, as the app last wrote it. */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  return page.evaluate(async (file) => {
    const preview = (
      globalThis as unknown as {
        netherPreview: {
          files: { read(path: string): Promise<{ text: string; missing?: boolean }> };
        };
      }
    ).netherPreview;
    const read = await preview.files.read(file);
    return read.missing === true ? undefined : read.text;
  }, path);
}

/** Opens the vault's settings at a tab, from the Settings menu. */
async function openSettings(page: Page, item: RegExp) {
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: item }).click();
  return page.getByRole("dialog", { name: "Settings" });
}

test("a feed added on the device shows its events beside a note, and adds them to it", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const asked: (string | null)[] = [];
  // The preview fetches from the page, which a feed must allow; the app's Go fetch needs no CORS.
  await page.route(feed, async (route) => {
    asked.push(route.request().headers().authorization ?? null);
    await route.fulfill({
      status: 200,
      contentType: "text/calendar; charset=utf-8",
      headers: { "access-control-allow-origin": "*" },
      body: calendar(),
    });
  });
  await page.route("https://calendar.example.test/nothing.ics", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      headers: { "access-control-allow-origin": "*" },
      body: "<html></html>",
    }),
  );
  const notes = await openSample(page);

  // The calendar is off until the vault turns it on.
  await notes.getByRole("button", { name: /Ideas/ }).click();
  const about = page.getByRole("complementary", { name: "About this note" });
  await expect(about.getByRole("region", { name: "Events" })).toHaveCount(0);

  const settings = await openSettings(page, /^Connections/);
  const tab = settings.getByRole("tabpanel", { name: "Connections" });
  await expect(tab.getByText("None yet.")).toBeVisible();
  await tab.getByRole("button", { name: "Add an ICS feed" }).click();
  // A page that is no calendar is refused, with why.
  await tab.getByLabel("Feed address").fill("https://calendar.example.test/nothing.ics");
  await tab.getByRole("button", { name: "Check and add" }).click();
  await expect(tab.getByRole("alert")).toHaveText("That address gives no calendar in iCal format.");
  await tab.getByLabel("Feed address").fill(feed.replace("https://", "webcal://"));
  await tab.getByRole("textbox", { name: "Name", exact: true }).fill("Work");
  expect(await violations(page)).toEqual([]);
  await tab.getByRole("button", { name: "Check and add" }).click();
  await expect(tab.getByRole("status")).toHaveText("Work is added.");
  // Only the feed's host shows; its whole address is its secret.
  await expect(tab.getByText("ICS feed at calendar.example.test.")).toBeVisible();
  await expect(tab).not.toContainText("private-abc123");
  await tab.getByRole("button", { name: "Close" }).click();

  const plugins = await openSettings(page, /^Plugins/);
  const pluginTab = plugins.getByRole("tabpanel", { name: "Plugins" });
  await expect(
    pluginTab.getByText(
      "It asks for reading the vault's notes and files, changing them, your ICS feeds, your CalDAV calendars, and your Google Calendar.",
    ),
  ).toBeVisible();
  await pluginTab.getByRole("checkbox", { name: "Calendar" }).check();
  await pluginTab.getByRole("button", { name: "Save" }).click();
  await expect(plugins).toBeHidden();
  await expect
    .poll(
      async () =>
        (
          JSON.parse((await fileText(page, ".nether/plugins.json")) ?? "{}") as Record<
            string,
            unknown
          >
        ).calendar,
    )
    .toBe(true);

  // Beside a note that is not a daily note, today's events.
  const events = about.getByRole("region", { name: "Events" });
  await expect(events.getByText("10:00-10:30 Standup (Room 2)")).toBeVisible();
  await expect(events).not.toContainText("Review");
  await expect(events.getByText(/^Updated at \d\d:\d\d$/)).toBeVisible();
  await events.getByRole("button", { name: "Add to the note" }).click();
  await expect(events.getByRole("status")).toHaveText("Added the day's events to the note.");
  await expect
    .poll(async () => fileText(page, "Projects/Ideas.md"))
    .toContain("- 10:00-10:30 Standup (Room 2)\n");
  // Checked as it was added, and read once, with no credential: its address is its secret.
  expect(asked).toEqual([null, null]);
  expect(await violations(page)).toEqual([]);
  expect(errors).toEqual([]);
});

/** A multistatus of one response, its found properties as XML. */
function found(href: string, props: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
    `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop>` +
    "<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>"
  );
}

test("a CalDAV account shows its calendar's events, once allowed to reach the host it names", async ({
  page,
}) => {
  const errors = errorsOf(page);
  const server = "https://dav.example.test";
  const other = "https://p1-dav.example.test";
  const today = new Date();
  const dentist = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:dentist@example.test",
    `DTSTART:${icsDay(today)}T150000`,
    `DTEND:${icsDay(today)}T153000`,
    "SUMMARY:Dentist",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const asked: string[] = [];
  // The preview fetches from the page, which the server must allow; the app's Go fetch needs no CORS.
  const answer = async (route: Route, body: string) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "PROPFIND, REPORT",
          "access-control-allow-headers": "authorization, content-type, depth",
        },
      });
      return;
    }
    asked.push(`${request.method()} ${request.url()} ${request.headers().authorization ?? "none"}`);
    await route.fulfill({
      status: 207,
      contentType: "application/xml; charset=utf-8",
      headers: { "access-control-allow-origin": "*" },
      body,
    });
  };
  await page.route(`${server}/**`, (route) =>
    route.request().url().endsWith("/ada/")
      ? answer(
          route,
          found(
            "/ada/",
            `<c:calendar-home-set><d:href>${other}/ada/calendars/</d:href></c:calendar-home-set>`,
          ),
        )
      : answer(
          route,
          found("/", "<d:current-user-principal><d:href>/ada/</d:href></d:current-user-principal>"),
        ),
  );
  await page.route(`${other}/**`, (route) =>
    route.request().method() === "REPORT"
      ? answer(
          route,
          found(
            "/ada/calendars/family/dentist.ics",
            `<d:getetag>"1"</d:getetag><c:calendar-data>${dentist}</c:calendar-data>`,
          ),
        )
      : answer(
          route,
          found(
            "/ada/calendars/family/",
            "<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Family</d:displayname>",
          ),
        ),
  );
  const notes = await openSample(page);

  const settings = await openSettings(page, /^Connections/);
  const tab = settings.getByRole("tabpanel", { name: "Connections" });
  await tab.getByRole("button", { name: "Add a CalDAV account" }).click();
  await tab.getByLabel("Server address").fill(`${server}/`);
  await tab.getByRole("textbox", { name: "Name", exact: true }).fill("Home");
  await tab.getByLabel("User name").fill("ada");
  await tab.getByLabel("App password").fill("app-pass");
  expect(await violations(page)).toEqual([]);
  await tab.getByRole("button", { name: "Check and add" }).click();
  await expect(tab.getByRole("status")).toHaveText("Home is added.");
  await expect(tab.getByText(`CalDAV at ${server}/. As ada.`)).toBeVisible();
  await tab.getByRole("button", { name: "Close" }).click();

  const plugins = await openSettings(page, /^Plugins/);
  const pluginTab = plugins.getByRole("tabpanel", { name: "Plugins" });
  await pluginTab.getByRole("checkbox", { name: "Calendar" }).check();
  await pluginTab.getByRole("button", { name: "Save" }).click();
  await expect(plugins).toBeHidden();

  // The server keeps the calendars at another host, and the person is asked first.
  await notes.getByRole("button", { name: /Ideas/ }).click();
  const question = page.getByRole("alertdialog", { name: "Let Home reach p1-dav.example.test?" });
  await expect(question).toContainText("sends your user name and password there too");
  await expect(question.getByRole("button", { name: "Don't allow" })).toBeFocused();
  expect(await violations(page)).toEqual([]);
  await question.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(question).toBeHidden();

  const about = page.getByRole("complementary", { name: "About this note" });
  const events = about.getByRole("region", { name: "Events" });
  await expect(events.getByText("15:00-15:30 Dentist")).toBeVisible();
  // The account now reaches the other host, as its line in the tab says.
  const again = await openSettings(page, /^Connections/);
  await expect(
    again.getByText(`CalDAV at ${server}/. Also reaches p1-dav.example.test. As ada.`),
  ).toBeVisible();
  // Every request carried the account's credential, the other host's too.
  const credential = `Basic ${btoa("ada:app-pass")}`;
  expect(asked.length).toBeGreaterThanOrEqual(5);
  expect(asked.every((each) => each.endsWith(credential))).toBe(true);
  expect(asked.some((each) => each.startsWith(`REPORT ${other}/ada/calendars/family/`))).toBe(true);
  expect(errors).toEqual([]);
});
