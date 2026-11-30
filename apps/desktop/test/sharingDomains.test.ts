// A workspace's sharing domains, as the apps read them (ADR 0089): an
// address's domain matched exactly, and domains as someone types them.
import { describe, expect, it } from "vitest";
import { addressDomain, typedDomains, withinDomains } from "../src/sharingDomains.ts";

describe("sharing domains", () => {
  it("match an address's domain exactly, and any with none", () => {
    expect(addressDomain("Ada@Example.ORG")).toBe("example.org");
    expect(withinDomains("ada@example.org", ["example.org"])).toBe(true);
    expect(withinDomains("ada@eu.example.org", ["example.org"])).toBe(false);
    expect(withinDomains("ada@elsewhere.example", null)).toBe(true);
  });

  it("are read as typed, between commas or a line each, once each", () => {
    expect(typedDomains(" Example.org, @corp.example\nexample.org ")).toEqual([
      "corp.example",
      "example.org",
    ]);
    expect(typedDomains("  ")).toEqual([]);
  });
});
