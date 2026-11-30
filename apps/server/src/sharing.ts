// Sharing within a workspace's domains (ADR 0089). While advanced
// permissions are on, a workspace may share only with people whose address
// is at its domains. Its owners set them; an instance admin sets them for
// every workspace, or for one set apart, which holds over its owners'. An
// admin may set a workspace apart with no domains, which lets it share with
// anyone. While a workspace has domains, no one gains access to it whose
// address is outside them: invitations name an address at them, accepting
// takes one, a grant goes to one, groups' places and grants reach only
// their members at them, and share links open only for someone signed in
// with a proved address at them. What was given before stays.
import { type Queryable, readText } from "./db.ts";

/** The most domains a workspace shares within. */
export const mostDomains = 50;

/** Where every workspace's domains, an instance admin's, are kept in instance_settings. */
export const everyDomainsKey = "permissions.sharing";

const domainLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const domainPattern = new RegExp(`^(?=.{1,253}$)(?:${domainLabel}\\.)+${domainLabel}$`);

/** An email domain as kept: trimmed and lowercase, or undefined when it is not one. */
export function domainOf(text: string): string | undefined {
  const domain = text.trim().toLowerCase().replace(/^@/, "");
  return domainPattern.test(domain) ? domain : undefined;
}

/** The domain of an address, lowercase. */
export function addressDomain(email: string): string {
  return (email.split("@").at(-1) ?? "").trim().toLowerCase();
}

/** Whether an address is at one of the domains: a domain matches exactly. Any is, with none. */
export function withinDomains(email: string, domains: readonly string[] | null): boolean {
  return domains === null || domains.includes(addressDomain(email));
}

/** Domains as a request or the database gives them: each kept once, in order; or why not. */
export function readDomains(given: readonly string[]): string[] | { readonly refused: string } {
  const domains = new Set<string>();
  for (const text of given) {
    const domain = domainOf(text);
    if (domain === undefined) return { refused: `${text} is not an email domain.` };
    domains.add(domain);
  }
  if (domains.size > mostDomains) {
    return { refused: `A workspace shares within at most ${String(mostDomains)} domains.` };
  }
  return [...domains].sort();
}

/** What a stored list of domains holds: the domains, or none for a value of another shape. */
function storedDomains(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((each): each is string => typeof each === "string");
}

/** Who set the domains that hold for a workspace. */
export type DomainsSetBy = "owners" | "instance" | "every";

/** The domains that hold for a workspace, or none when it shares with anyone, and who set them. */
export interface Sharing {
  readonly domains: readonly string[] | null;
  readonly setBy: DomainsSetBy | null;
  /** Its owners' own, which hold only while no instance admin's does. */
  readonly owners: readonly string[];
}

/** Every workspace's domains, as an instance admin set them: none when not set. */
export async function everyDomains(db: Queryable): Promise<string[]> {
  const { rows } = await db.query("SELECT value FROM instance_settings WHERE key = $1", [
    everyDomainsKey,
  ]);
  return storedDomains(rows[0]?.value) ?? [];
}

/**
 * What holds for a workspace: an instance admin's domains for it alone,
 * else theirs for every workspace, else its owners'.
 */
export async function sharingOf(db: Queryable, workspace: string): Promise<Sharing> {
  const { rows } = await db.query(
    "SELECT owner_domains, admin_domains FROM workspace_sharing WHERE workspace_id = $1",
    [workspace],
  );
  const row = rows[0];
  const owners = storedDomains(row?.owner_domains) ?? [];
  const apart = storedDomains(row?.admin_domains);
  if (apart !== null) {
    return { domains: apart.length === 0 ? null : apart, setBy: "instance", owners };
  }
  const every = await everyDomains(db);
  if (every.length > 0) return { domains: every, setBy: "every", owners };
  return {
    domains: owners.length === 0 ? null : owners,
    setBy: owners.length === 0 ? null : "owners",
    owners,
  };
}

/** Why someone outside a workspace's domains is refused, naming them. */
export function outsideDomains(domains: readonly string[]): string {
  return `This workspace shares only with addresses at ${domains.join(", ")}.`;
}

/** The SQL that holds when account `alias`'s address is at the domains in `param`, a text[], or none for any. */
export function atDomainsSql(alias: string, param: string): string {
  return `(${param}::text[] IS NULL OR substring(${alias}.email_key from '[^@]*$') = ANY(${param}::text[]))`;
}

/** The domains a server's own single sign-on providers and directories speak for, to offer. */
export async function serverDomains(db: Queryable): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT domain FROM sso_domains UNION SELECT domain FROM directory_domains ORDER BY domain`,
  );
  return rows.map((row) => readText(row, "domain"));
}
