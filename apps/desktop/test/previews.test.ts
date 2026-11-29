// Link previews from plugins (ADR 0090): an entry by its hosts or its
// connections' web hosts, a card read in plain fields within their bounds,
// and a note's previews asking a plugin as the note shows a link, again
// only after an hour, keeping what it had when the service is away.
import type { LinkPreviewCard } from "@nether/plugin-api";
import { MemoryFiles, MemoryStore, Vault } from "@nether/storage";
import { describe, expect, it } from "vitest";
import { linkPreviews, pluginPreviewAge, readPreviews } from "../src/linkPreviews.ts";
import { LinkPreviewRegistry, readCard } from "../src/plugins/previews.ts";

const issue = "https://github.com/fzn0x/nether/issues/1";

describe("LinkPreviewRegistry", () => {
  it("finds the entry of a link's host, or of a connection's web host, over https alone", async () => {
    const registry = new LinkPreviewRegistry();
    const answer = () => Promise.resolve(undefined);
    const stop = registry.add({
      id: "github:issues",
      plugin: "github",
      hosts: ["github.com"],
      connectionHosts: () => Promise.resolve(["ghe.example.org"]),
      preview: answer,
      act: () => Promise.resolve(),
    });
    expect((await registry.forUrl(issue))?.id).toBe("github:issues");
    expect((await registry.forUrl("https://GHE.example.org/a/b/pull/2"))?.id).toBe("github:issues");
    expect(await registry.forUrl("http://github.com/a")).toBeUndefined();
    expect(await registry.forUrl("https://gitlab.com/a")).toBeUndefined();
    expect(await registry.forUrl("not a link")).toBeUndefined();
    stop();
    expect(await registry.forUrl(issue)).toBeUndefined();
  });
});

describe("readCard", () => {
  it("reads plain fields, cut to their bounds, and leaves out what does not read", () => {
    expect(
      readCard({
        title: "  #1  Crash\non start ",
        site: "fzn0x/nether",
        state: "open",
        description: "x".repeat(2000),
        facts: [
          { name: "Author", value: "octocat" },
          { name: "Odd" },
          ...Array.from({ length: 20 }, (_, at) => ({ name: `F${String(at)}`, value: "v" })),
        ],
        actions: [{ id: "copy", name: "Copy into the note" }, { id: "no way", name: "X" }, "odd"],
      }),
    ).toMatchObject({
      title: "#1 Crash on start",
      site: "fzn0x/nether",
      state: "open",
      actions: [{ id: "copy", name: "Copy into the note" }],
    });
    const long = readCard({ title: "T", description: "x".repeat(2000) });
    expect(long?.description).toHaveLength(1000);
    expect(
      readCard({ title: "T", facts: Array.from({ length: 20 }, () => ({ name: "a", value: "b" })) })
        ?.facts,
    ).toHaveLength(12);
    expect(readCard({ title: " " })).toBeUndefined();
    expect(readCard("odd")).toBeUndefined();
    expect(readCard(null)).toBeUndefined();
  });
});

describe("a note's link previews", () => {
  async function vaultOf() {
    const vault = new Vault(new MemoryFiles({ "a.md": "A" }), new MemoryStore());
    await vault.open();
    return vault;
  }

  it("asks the plugin as the note shows a link, again after an hour, and does its actions for the note", async () => {
    const vault = await vaultOf();
    const registry = new LinkPreviewRegistry();
    let asked = 0;
    let away = false;
    const acted: string[] = [];
    const card: LinkPreviewCard = {
      title: "#1 Crash",
      state: "open",
      facts: [{ name: "Author", value: "octocat" }],
    };
    registry.add({
      id: "github:issues",
      plugin: "github",
      hosts: ["github.com"],
      preview: () => {
        asked++;
        return away ? Promise.reject(new Error("offline")) : Promise.resolve(card);
      },
      act: (action, url, note) => {
        acted.push(`${action} ${url} ${note?.path ?? ""}`);
        return Promise.resolve();
      },
    });
    let now = 1_000_000;
    const previews = linkPreviews(
      vault,
      registry,
      { id: "n1", title: "A", path: "a.md" },
      () => now,
    );
    previews.refresh?.(issue);
    await expect
      .poll(() => previews.get(issue))
      .toMatchObject({ ...card, plugin: "github:issues", read: now });
    // Kept in the vault's file, after which the note asks again only when it is old.
    await expect
      .poll(async () => readPreviews(await vault.readData("previews")).get(issue)?.read)
      .toBe(now);
    await new Promise((resolve) => setTimeout(resolve, 0));
    previews.refresh?.(issue);
    now += pluginPreviewAge - 1;
    previews.refresh?.(issue);
    expect(asked).toBe(1);
    // An hour on, asked again; away, what it kept stays.
    now += 2;
    away = true;
    previews.refresh?.(issue);
    await expect.poll(() => asked).toBe(2);
    expect(previews.get(issue)?.title).toBe("#1 Crash");
    await previews.act?.(issue, "copy");
    expect(acted).toEqual([`copy ${issue} a.md`]);
    await expect(previews.act?.("https://example.org/", "copy")).rejects.toThrow(
      "No plugin here previews this link any longer.",
    );
    // A link no plugin previews is not asked as its note shows it.
    previews.refresh?.("https://example.org/page");
    expect(asked).toBe(2);
    // What the vault keeps reads back as it was.
    await expect
      .poll(async () => readPreviews(await vault.readData("previews")).get(issue))
      .toMatchObject({
        title: "#1 Crash",
        plugin: "github:issues",
        facts: [{ name: "Author", value: "octocat" }],
      });
    expect(
      readPreviews({ [issue]: { title: 1, facts: [{ name: "a" }], read: "x" }, odd: 3 }),
    ).toEqual(new Map([[issue, {}]]));
  });
});
