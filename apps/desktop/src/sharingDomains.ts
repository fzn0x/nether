// A workspace's sharing domains, as the apps read them (ADR 0089): while a
// workspace has domains, the apps refuse before sending what the server
// would refuse, an invitation or a grant to an address outside them, and
// mark the people outside them. A domain matches exactly.

/** The domain of an address, lowercase. */
export function addressDomain(email: string): string {
  return (email.split("@").at(-1) ?? "").trim().toLowerCase();
}

/** Whether an address is at one of the domains; any is, with none. */
export function withinDomains(email: string, domains: readonly string[] | null): boolean {
  return domains === null || domains.includes(addressDomain(email));
}

/** Domains as someone types them, one a line or between commas: lowercase, each once, in order. */
export function typedDomains(text: string): string[] {
  const domains = text
    .split(/[\s,]+/)
    .map((each) => each.trim().toLowerCase().replace(/^@/, ""))
    .filter((each) => each !== "");
  return [...new Set(domains)].sort();
}
