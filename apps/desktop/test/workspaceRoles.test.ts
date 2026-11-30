// What a vault keeps of what its account's roles may do in its workspace
// (ADR 0089): the server's last word, for that workspace alone, which holds
// while the server cannot answer.
import { MemoryFiles, MemoryStore, Vault } from "@nether/storage";
import { describe, expect, it } from "vitest";
import { builtInMay } from "../src/roles.ts";
import { type WorkspaceRoles, keepRoles, knownRoles } from "../src/workspaceRoles.ts";

async function openVault() {
  const vault = new Vault(new MemoryFiles({ "Ideas.md": "# Ideas\n" }), new MemoryStore());
  await vault.open();
  return vault;
}

const viewer: WorkspaceRoles = {
  may: { ...builtInMay.member, general: "view", atMost: "view" },
  customRoles: [{ id: "r1", name: "Viewer", group: null }],
  permissions: true,
  sharingDomains: ["example.org"],
};

describe("what a vault keeps of its roles", () => {
  it("keeps the server's last word, for its workspace alone", async () => {
    const vault = await openVault();
    expect(await knownRoles(vault, "w1")).toBeUndefined();
    await keepRoles(vault, "w1", viewer);
    expect(await knownRoles(vault, "w1")).toEqual(viewer);
    expect(await knownRoles(vault, "w2")).toBeUndefined();
    // What it cannot read is not kept.
    await vault.settings.setSetting("roles.workspace", new TextEncoder().encode("{"));
    expect(await knownRoles(vault, "w1")).toBeUndefined();
  });
});
