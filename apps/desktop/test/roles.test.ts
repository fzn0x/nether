// What a role may do, as the apps read it (ADR 0089): the built-in roles'
// settings, a server's answer read with its role's as the fallback, who may
// give a role, and settings kept together as the server asks.
import { describe, expect, it } from "vitest";
import {
  builtInMay,
  choiceOf,
  covers,
  heldTogether,
  invitesMembers,
  mayOf,
  readChoice,
  readMay,
  seesMembers,
} from "../src/roles.ts";

describe("what a role may do", () => {
  it("is each built-in role's own, a guest's for a name the app does not know", () => {
    expect(mayOf("admin")).toEqual(builtInMay.owner);
    expect(mayOf("member")).toMatchObject({ members: "see", workspace: false, general: "full" });
    expect(mayOf("ruler")).toEqual(builtInMay.guest);
    expect(seesMembers(builtInMay.guest)).toBe(false);
    expect(invitesMembers(builtInMay.member)).toBe(false);
    expect(invitesMembers({ ...builtInMay.member, members: "invite" })).toBe(true);
  });

  it("reads a server's answer, each setting it lacks or does not know its fallback's", () => {
    expect(
      readMay({ general: "view", export: false, members: "all", atMost: 3 }, builtInMay.member),
    ).toEqual({ ...builtInMay.member, general: "view", export: false });
    expect(readMay(undefined, builtInMay.guest)).toEqual(builtInMay.guest);
    expect(readMay(["full"], builtInMay.member)).toEqual(builtInMay.member);
  });

  it("gives no role that does more in any setting", () => {
    expect(covers(builtInMay.admin, builtInMay.member)).toBe(true);
    expect(covers(builtInMay.member, builtInMay.admin)).toBe(false);
    expect(covers({ ...builtInMay.member, members: "manage" }, builtInMay.member)).toBe(true);
    expect(
      covers({ ...builtInMay.member, members: "manage" }, { ...builtInMay.member, export: false }),
    ).toBe(true);
    expect(covers({ ...builtInMay.member, export: false }, builtInMay.member)).toBe(false);
  });

  it("is held together below full access, as the server asks", () => {
    expect(heldTogether(builtInMay.member)).toEqual(builtInMay.member);
    expect(heldTogether({ ...builtInMay.member, atMost: "view" })).toEqual({
      ...builtInMay.member,
      general: "view",
      atMost: "view",
      teamspaces: "join",
      guests: false,
      shareLinks: false,
      publishing: false,
    });
    // A General below At most stays, as does a teamspace joined.
    expect(
      heldTogether({ ...builtInMay.guest, general: "comment", atMost: "edit", teamspaces: "join" }),
    ).toMatchObject({ general: "comment", teamspaces: "join", guests: false });
  });

  it("is chosen in a role list as a built-in role, or a custom role on its base", () => {
    expect(choiceOf("member", null)).toBe("member");
    expect(readChoice(choiceOf("member", "r1"))).toEqual({ role: "member", customRole: "r1" });
    expect(readChoice("admin")).toEqual({ role: "admin", customRole: null });
  });
});
