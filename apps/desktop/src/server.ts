// Talking to a Nether server (ADR 0036): its address as someone types it,
// the ways it offers to sign in, and signing in with a password, a code it
// emails, or its OpenID Connect provider, or single sign-on's provider
// for the address's domain (ADR 0080). Requests go through the
// backend's fetch: Go makes them in the desktop app, so the page's CORS
// does not apply, and the browser does in the preview.
import { type MessageKey, t } from "./messages.ts";
import { type HeldRole, type RoleMay, type RoleName, builtInMay, mayOf, readMay } from "./roles.ts";

/** The account signed in to a server as. */
export interface ServerUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly instanceAdmin: boolean;
}

export interface SignedIn {
  readonly token: string;
  readonly user: ServerUser;
}

export interface SignInMethods {
  readonly password: boolean;
  readonly emailCode: boolean;
  /** The provider's name, when the server signs in with one. */
  readonly oidc: { readonly name: string } | null;
  /** The single sign-on providers its console names (ADR 0080), by their short names; none while that is off. */
  readonly sso: readonly SsoProvider[];
  /** Whether every account signs in through a provider, instance admins aside. */
  readonly ssoEveryone: boolean;
}

/** A single sign-on provider the server's console names. */
export interface SsoProvider {
  readonly id: string;
  readonly name: string;
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  /** Whether its members' apps encrypt it, so the server cannot read it (ADR 0038). */
  readonly encrypted: boolean;
  /** Whether its members' apps offer AI in it, as its owners and admins choose (ADR 0068). */
  readonly ai: boolean;
  /** Whether its server's data policy lets its notes be exported (ADR 0088). */
  readonly exportAllowed: boolean;
  /** How many days its server's policy keeps its vaults' trash; null for each vault's own. */
  readonly trashDays: number | null;
  /** Whether its server's policy holds it: nothing of it deleted for good. */
  readonly legalHold: boolean;
  /** What the account's roles may do there (ADR 0089), for the apps to offer only that. */
  readonly may: RoleMay;
  /** The custom roles that hold for the account there, its own and its groups'. */
  readonly customRoles: readonly HeldRole[];
  /** The domains it shares within, or null for anyone (ADR 0089). */
  readonly sharingDomains: readonly string[] | null;
}

/** A number of days a policy keeps something, or null for none it sets. */
function daysOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

/** What a page's share links may do under its workspace's data policy (ADR 0088). */
export type LinksPolicy = "on" | "view" | "off";

/** Where the browser comes back to after a provider, and the wait for it. */
export interface LoopbackWait {
  readonly redirect: string;
  /**
   * Opens the provider so that it comes back to this wait, as a phone's
   * sign-in sheet or tab does (ADR 0087); absent where the system's browser
   * opens it, as on the desktop.
   */
  readonly open?: (url: string) => Promise<void>;
  /** The query the browser comes back with, as its `code` or `error`. */
  wait(): Promise<Readonly<Record<string, string>>>;
  close(): Promise<void>;
}

type Fetch = typeof fetch;

/** A server's answer that is not a success, with the message it gave. */
export class ServerError extends Error {
  readonly status: number;
  /** The provider an address must sign in with, when the server named one (ADR 0080). */
  readonly sso: SsoProvider | undefined;

  constructor(status: number, message: string, sso?: SsoProvider) {
    super(message);
    this.name = "ServerError";
    this.status = status;
    this.sso = sso;
  }
}

/** A provider as a server names it, or undefined. */
function providerOf(value: unknown): SsoProvider | undefined {
  const provider = record(value);
  return typeof provider.id === "string" && typeof provider.name === "string"
    ? { id: provider.id, name: provider.name }
    : undefined;
}

/**
 * A server's address from what someone typed: https:// when they gave no
 * scheme, without a path; undefined when it is not one.
 */
export function serverAddress(typed: string): string | undefined {
  const text = typed.trim();
  if (text === "") return undefined;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return undefined;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.pathname.replace(/\/+$/, "") !== ""
  ) {
    return undefined;
  }
  return url.origin;
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** A text of a server's answer; it throws when the answer has none there. */
function text(value: unknown, base: string): string {
  if (typeof value !== "string") throw new ServerError(0, t("serverOddAnswer", { server: base }));
  return value;
}

/** Sends a request to a server and gives its answer's JSON, or throws a ServerError. */
export async function request(
  fetcher: Fetch,
  base: string,
  path: string,
  options: { readonly method?: string; readonly body?: unknown; readonly token?: string } = {},
): Promise<unknown> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;
  let response: Response;
  try {
    response = await fetcher(base + path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ServerError(0, t("serverUnreachable", { server: base, reason }));
  }
  if (response.status === 204) return undefined;
  const answer: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = record(answer).message;
    throw new ServerError(
      response.status,
      typeof message === "string"
        ? message
        : t("serverAnswered", { server: base, status: response.status }),
      providerOf(record(answer).sso),
    );
  }
  return answer;
}

/** The versions a server keeps of a note, the latest first (ADR 0041). */
export async function noteVersions(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  note: string,
): Promise<{ id: string; time: number }[]> {
  const path = `/api/workspaces/${workspaceId}/documents/${note}/versions`;
  const answer = record(await request(fetcher, base, path, { token }));
  const versions = Array.isArray(answer.versions) ? (answer.versions as unknown[]) : [];
  return versions.map((item) => {
    const version = record(item);
    const time = Date.parse(text(version.time, base));
    if (Number.isNaN(time)) throw new ServerError(0, t("serverOddAnswer", { server: base }));
    return { id: text(version.id, base), time };
  });
}

/** One of a note's versions on a server, as the Yjs state it was. */
export async function noteVersionState(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  note: string,
  version: string,
): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetcher(
      `${base}/api/workspaces/${workspaceId}/documents/${note}/versions/${version}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ServerError(0, t("serverUnreachable", { server: base, reason }));
  }
  if (!response.ok) {
    throw new ServerError(
      response.status,
      t("serverAnswered", { server: base, status: response.status }),
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

function userOf(answer: unknown, base: string): ServerUser {
  const user = record(answer);
  return {
    id: text(user.id, base),
    name: text(user.name, base),
    email: text(user.email, base),
    instanceAdmin: user.instanceAdmin === true,
  };
}

function signedIn(answer: unknown, base: string): SignedIn {
  const body = record(answer);
  // The web app's answer has none: the session is in a cookie (ADR 0053).
  const token = body.token === undefined && "expiresAt" in body ? "" : text(body.token, base);
  return { token, user: userOf(body.user, base) };
}

/** How a server offers to sign in; it throws when the address is not a Nether server's. */
export async function signInMethods(fetcher: Fetch, base: string): Promise<SignInMethods> {
  const answer = record(await request(fetcher, base, "/api/sign-in-methods"));
  if (typeof answer.password !== "boolean") {
    throw new ServerError(0, t("notNetherServer", { server: base }));
  }
  const oidc = record(answer.oidc);
  const sso = await ssoOffer(fetcher, base);
  return {
    password: answer.password,
    emailCode: answer.emailCode === true,
    oidc: typeof oidc.name === "string" ? { name: oidc.name } : null,
    sso: sso.providers,
    ssoEveryone: sso.everyone,
  };
}

/**
 * The single sign-on providers a server offers, and whether everyone signs
 * in through one: none from one whose single sign-on is off, or older.
 */
export async function ssoOffer(
  fetcher: Fetch,
  base: string,
): Promise<{ providers: SsoProvider[]; everyone: boolean }> {
  let answer: unknown;
  try {
    answer = await request(fetcher, base, "/api/sso");
  } catch {
    return { providers: [], everyone: false };
  }
  const providers = record(answer).providers;
  return {
    providers: (Array.isArray(providers) ? (providers as unknown[]) : []).flatMap((item) => {
      const provider = providerOf(item);
      return provider === undefined ? [] : [provider];
    }),
    everyone: record(answer).everyone === true,
  };
}

/** The single sign-on providers a server offers. */
export async function ssoProviders(fetcher: Fetch, base: string): Promise<SsoProvider[]> {
  return (await ssoOffer(fetcher, base)).providers;
}

/**
 * The provider an address signs in through, by its domain alone, and
 * whether it must (ADR 0080); none from a server without single sign-on.
 */
export async function findProvider(
  fetcher: Fetch,
  base: string,
  email: string,
): Promise<{ provider: SsoProvider | undefined; required: boolean }> {
  let answer: unknown;
  try {
    answer = await request(fetcher, base, "/api/sso/find", { body: { email: email.trim() } });
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) {
      return { provider: undefined, required: false };
    }
    throw error;
  }
  return {
    provider: providerOf(record(answer).provider),
    required: record(answer).required === true,
  };
}

export async function signInWithPassword(
  fetcher: Fetch,
  base: string,
  email: string,
  password: string,
): Promise<SignedIn> {
  return signedIn(
    await request(fetcher, base, "/api/sessions", { body: { email: email.trim(), password } }),
    base,
  );
}

/** Whether the server has no account yet, and waits to be set up with the code in its log (ADR 0031). */
export async function setupNeeded(fetcher: Fetch, base: string): Promise<boolean> {
  return record(await request(fetcher, base, "/api/setup")).needed === true;
}

/** What first-run setup makes: the admin's account and the first workspace. */
export interface Setup {
  /** The code the server writes to its log. */
  readonly code: string;
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly workspace: string;
}

/** Sets a new server up, once, and signs its admin in. */
export async function setUpServer(fetcher: Fetch, base: string, setup: Setup): Promise<SignedIn> {
  return signedIn(
    await request(fetcher, base, "/api/setup", {
      body: {
        code: setup.code.trim(),
        name: setup.name.trim(),
        email: setup.email.trim(),
        password: setup.password,
        workspace: setup.workspace.trim(),
      },
    }),
    base,
  );
}

/** Asks the server to email a code to sign in with. */
export async function askForCode(fetcher: Fetch, base: string, email: string): Promise<void> {
  await request(fetcher, base, "/api/sign-in-codes", { body: { email: email.trim() } });
}

export async function redeemCode(
  fetcher: Fetch,
  base: string,
  email: string,
  code: string,
): Promise<SignedIn> {
  return signedIn(
    await request(fetcher, base, "/api/sign-in-codes/redeem", {
      body: { email: email.trim(), code },
    }),
    base,
  );
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A PKCE verifier, and its S256 challenge (RFC 7636). */
export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** Why a sign-in with a provider failed, by the error the server sent back. */
const providerErrors: Readonly<Record<string, MessageKey>> = {
  access_denied: "providerCancelled",
  no_account: "providerNoAccount",
  email_not_verified: "providerUnverified",
  invitation: "providerInvitation",
  other_address: "providerOtherAddress",
  no_address: "providerNoAddress",
  provider_error: "providerFailed",
  outside_domains: "providerOutsideDomains",
  sso_required: "providerSsoRequired",
};

/**
 * Signs in with the server's provider, as RFC 8252 has an app do: the
 * system's browser signs in at the provider, comes back to the app's
 * loopback address, or a phone's own scheme, with a code, which the app
 * redeems with its verifier.
 * The provider is the server's own (ADR 0034), or one of its console's by
 * its short name (ADR 0080). With an invitation's token, the account it
 * signs in to accepts it.
 */
export async function signInWithProvider(
  fetcher: Fetch,
  base: string,
  loopback: LoopbackWait,
  openUrl: (url: string) => Promise<void>,
  sso?: string,
  invitation?: string,
): Promise<SignedIn> {
  const paths =
    sso === undefined
      ? { flows: "/api/oidc/flows", redeem: "/api/oidc/redeem" }
      : { flows: `/api/sso/${encodeURIComponent(sso)}/flows`, redeem: "/api/sso/redeem" };
  try {
    const { verifier, challenge } = await pkce();
    const flow = record(
      await request(fetcher, base, paths.flows, {
        body: {
          redirect: loopback.redirect,
          challenge,
          ...(invitation === undefined ? {} : { invitation }),
        },
      }),
    );
    await (loopback.open ?? openUrl)(text(flow.url, base));
    const query = await loopback.wait();
    const error = query.error;
    if (error !== undefined) {
      const key = providerErrors[error];
      throw new ServerError(401, key === undefined ? t("providerUnknown", { error }) : t(key));
    }
    return signedIn(
      await request(fetcher, base, paths.redeem, {
        body: { code: query.code ?? "", verifier },
      }),
      base,
    );
  } finally {
    await loopback.close();
  }
}

/**
 * The account a token signs in, the workspaces it is in, and the endpoints
 * the server locks AI to: null when it locks nothing (ADR 0086).
 */
export async function account(
  fetcher: Fetch,
  base: string,
  token: string,
): Promise<{
  user: ServerUser;
  workspaces: Workspace[];
  aiEndpoints: readonly string[] | null;
  /** Whether the server's advanced permissions are on, so its workspaces have custom roles. */
  permissions: boolean;
}> {
  const answer = record(await request(fetcher, base, "/api/me", { token }));
  const workspaces = Array.isArray(answer.workspaces) ? (answer.workspaces as unknown[]) : [];
  return {
    user: userOf(answer.user, base),
    workspaces: workspaces.map((item) => {
      const workspace = record(item);
      return {
        id: text(workspace.id, base),
        name: text(workspace.name, base),
        role: text(workspace.role, base),
        encrypted: workspace.encryption === "end-to-end",
        // A server from before the switch offers it always.
        ai: workspace.ai !== false,
        // A server from before data policies, or with none, keeps nothing.
        exportAllowed: record(workspace.policies).export !== false,
        trashDays: daysOf(record(workspace.policies).trashDays),
        legalHold: record(workspace.policies).legalHold === true,
        // A server from before ADR 0089 gives the role's own settings.
        may: readMay(workspace.may, mayOf(text(workspace.role, base))),
        customRoles: heldRoles(workspace.customRoles),
        sharingDomains: domainsOf(workspace.sharingDomains),
      };
    }),
    // A server from before the lock locks nothing.
    aiEndpoints: Array.isArray(answer.aiEndpoints)
      ? (answer.aiEndpoints as unknown[]).filter(
          (endpoint): endpoint is string => typeof endpoint === "string",
        )
      : null,
    permissions: answer.permissions === true,
  };
}

/** Domains as an answer gives them, or null for none, as from an older server. */
export function domainsOf(value: unknown): string[] | null {
  return Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string")
    : null;
}

/** A custom role an answer names, or null for none, or one it names oddly. */
function roleNameOf(value: unknown): RoleName | null {
  const role = record(value);
  return typeof role.id === "string" && typeof role.name === "string"
    ? { id: role.id, name: role.name }
    : null;
}

/** The custom roles that hold for an account, as /api/me gives them; none from an older server. */
function heldRoles(value: unknown): HeldRole[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((each: unknown) => {
    const named = roleNameOf(each);
    if (named === null) return [];
    return [{ ...named, group: roleNameOf(record(each).group) }];
  });
}

/** Turns AI on or off for a workspace's members, as its owners and admins may. */
export async function setWorkspaceAi(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  on: boolean,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}`, {
    method: "PATCH",
    token,
    body: { ai: on },
  });
}

/** Signs a session out on the server; the app forgets its token either way. */
export async function signOut(fetcher: Fetch, base: string, token: string): Promise<void> {
  await request(fetcher, base, "/api/sessions/current", { method: "DELETE", token });
}

/** An account's keys for encrypted workspaces, as the server keeps them, in base64. */
export interface AccountKeys {
  readonly publicKey: string;
  /** The private key, in a box only the account's recovery phrase opens. */
  readonly recoveryBox: string;
}

/** What an app exported from a vault linked to a workspace, as it tells the server (ADR 0081). */
export interface ExportMade {
  readonly scope: "note" | "folder" | "vault" | "view";
  readonly format: "markdown" | "html" | "pdf" | "csv";
  /** How many notes, or a view's rows. */
  readonly notes: number;
}

/**
 * Tells a workspace's server of an export made from its vault, so its audit
 * log records it: what, in which format and how many notes, never a note's
 * text.
 */
export async function reportExport(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  made: ExportMade,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${encodeURIComponent(workspaceId)}/exports`, {
    token,
    body: made,
  });
}

/** The account's keys on the server; undefined when it has none yet. */
export async function accountKeys(
  fetcher: Fetch,
  base: string,
  token: string,
): Promise<AccountKeys | undefined> {
  try {
    const answer = record(await request(fetcher, base, "/api/me/keys", { token }));
    return { publicKey: text(answer.publicKey, base), recoveryBox: text(answer.recoveryBox, base) };
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) return undefined;
    throw error;
  }
}

export async function saveAccountKeys(
  fetcher: Fetch,
  base: string,
  token: string,
  keys: AccountKeys,
): Promise<void> {
  await request(fetcher, base, "/api/me/keys", { method: "PUT", token, body: keys });
}

/** Makes a workspace the account owns: encrypted when given its key sealed to its maker. */
export async function makeWorkspace(
  fetcher: Fetch,
  base: string,
  token: string,
  name: string,
  sealedKey?: string,
): Promise<Workspace> {
  const answer = record(
    await request(fetcher, base, "/api/workspaces", {
      token,
      body: sealedKey === undefined ? { name } : { name, encryption: "end-to-end", sealedKey },
    }),
  );
  return {
    id: text(answer.id, base),
    name: text(answer.name, base),
    role: text(answer.role, base),
    encrypted: answer.encryption === "end-to-end",
    ai: answer.ai !== false,
    // Its data policy comes in /api/me, which a vault linked to it asks.
    exportAllowed: true,
    trashDays: null,
    legalHold: false,
    // Its maker owns it, with no custom role.
    may: mayOf(text(answer.role, base)),
    customRoles: [],
    sharingDomains: null,
  };
}

/** The account's sealed copy of an encrypted workspace's key; undefined while no member has sealed one. */
export async function sealedWorkspaceKey(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<{ version: number; sealedKey: string } | undefined> {
  try {
    const answer = record(
      await request(fetcher, base, `/api/workspaces/${workspaceId}/key`, { token }),
    );
    const version = answer.version;
    if (typeof version !== "number") return undefined;
    return { version, sealedKey: text(answer.sealedKey, base) };
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) return undefined;
    throw error;
  }
}

/** The members of an encrypted workspace waiting for its key, with their public keys. */
export async function keylessMembers(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<{ userId: string; publicKey: string; version: number }[]> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/keyless`, { token }),
  );
  const members = Array.isArray(answer.members) ? (answer.members as unknown[]) : [];
  return members.map((item) => {
    const member = record(item);
    return {
      userId: text(member.userId, base),
      publicKey: text(member.publicKey, base),
      version: typeof member.version === "number" ? member.version : 1,
    };
  });
}

/** Gives a member the workspace's key, sealed to their public key. */
export async function sealForMember(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  userId: string,
  sealed: { version: number; sealedKey: string },
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/keys/${userId}`, {
    method: "PUT",
    token,
    body: sealed,
  });
}

/** A workspace's member, as its owners and admins manage them. */
export interface Member {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: string;
  /** Its own custom role, on `role` as its base, while advanced permissions are on (ADR 0089). */
  readonly customRole: RoleName | null;
  /** Whether a directory deactivated the account, which then signs in no way (ADR 0085). */
  readonly deactivated: boolean;
  /** The groups that give it a place, the highest role first: below it, its role is the directory's. */
  readonly groups: readonly {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    /** The custom role the group gives, on `role` as its base. */
    readonly customRole: RoleName | null;
  }[];
}

/** A workspace's members, by name; a guest is refused the list. */
export async function members(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<Member[]> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/members`, { token }),
  );
  const list = Array.isArray(answer.members) ? (answer.members as unknown[]) : [];
  return list.map((item) => {
    const member = record(item);
    return {
      id: text(member.id, base),
      name: text(member.name, base),
      email: text(member.email, base),
      role: text(member.role, base),
      customRole: roleNameOf(member.customRole),
      deactivated: member.deactivated === true,
      groups: Array.isArray(member.groups)
        ? (member.groups as unknown[]).map((each) => {
            const group = record(each);
            return {
              id: text(group.id, base),
              name: text(group.name, base),
              role: text(group.role, base),
              customRole: roleNameOf(group.customRole),
            };
          })
        : [],
    };
  });
}

/**
 * Changes a member's role, as an owner or admin may: a built-in role, or a
 * custom role of the workspace on it as its base (ADR 0089).
 */
export async function setMemberRole(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  userId: string,
  role: string,
  customRole: string | null = null,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/members/${userId}`, {
    method: "PATCH",
    token,
    body: customRole === null ? { role } : { role, customRole },
  });
}

/** Removes a member, or, given the account's own ID, leaves the workspace. */
export async function removeMember(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  userId: string,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/members/${userId}`, {
    method: "DELETE",
    token,
  });
}

/** The bases a custom role may have: never an owner's. */
export const customBases = ["admin", "member", "guest"] as const;
export type CustomBase = (typeof customBases)[number];

/** A workspace's custom role, as those who see its members see it (ADR 0089). */
export interface CustomRole {
  readonly id: string;
  readonly name: string;
  /** The built-in role it adjusts, and acts as while advanced permissions are off. */
  readonly base: CustomBase;
  readonly settings: RoleMay;
  /** How many members hold it as their own. */
  readonly members: number;
  /** How many of a directory's groups give it. */
  readonly groups: number;
}

function customRoleOf(value: unknown, base: string): CustomRole {
  const role = record(value);
  const kind = customBases.find((each) => each === role.base) ?? "guest";
  return {
    id: text(role.id, base),
    name: text(role.name, base),
    base: kind,
    settings: readMay(role.settings, builtInMay[kind]),
    members: typeof role.members === "number" ? role.members : 0,
    groups: typeof role.groups === "number" ? role.groups : 0,
  };
}

/**
 * A workspace's custom roles, by name; undefined while the server's
 * advanced permissions are off, or it has none, as an older server.
 */
export async function customRoles(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<CustomRole[] | undefined> {
  let answer: unknown;
  try {
    answer = await request(fetcher, base, `/api/workspaces/${workspaceId}/roles`, { token });
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) return undefined;
    throw error;
  }
  const list = record(answer).roles;
  return Array.isArray(list) ? list.map((each: unknown) => customRoleOf(each, base)) : [];
}

/** Makes a custom role, as a workspace's owners do. */
export async function makeRole(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  role: { readonly name: string; readonly base: CustomBase; readonly settings: RoleMay },
): Promise<CustomRole> {
  return customRoleOf(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/roles`, { token, body: role }),
    base,
  );
}

/** Renames a custom role, or changes its settings, for everyone who holds it at once. */
export async function changeRole(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  roleId: string,
  change: { readonly name?: string; readonly settings?: RoleMay },
): Promise<CustomRole> {
  return customRoleOf(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/roles/${roleId}`, {
      method: "PATCH",
      token,
      body: change,
    }),
    base,
  );
}

/** Deletes a custom role no one holds. */
export async function deleteRole(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  roleId: string,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/roles/${roleId}`, {
    method: "DELETE",
    token,
  });
}

/** A group a workspace may grant teamspaces and pages to (ADR 0089). */
export interface WorkspaceGroup {
  readonly id: string;
  readonly name: string;
  /** The workspace's own group, or a directory's. */
  readonly kind: "workspace" | "directory";
  /** A directory's group's directory. */
  readonly directory: { readonly id: string; readonly name: string } | null;
  /** The role a directory's group gives here, mapped; null when it is offered for access alone. */
  readonly role: string | null;
  /** How many of its members are in the workspace. */
  readonly members: number;
  /** An own group's members, to a role that manages them; none otherwise. */
  readonly people: readonly string[] | undefined;
}

function groupOf(value: unknown, base: string): WorkspaceGroup {
  const group = record(value);
  const directory = record(group.directory);
  return {
    id: text(group.id, base),
    name: text(group.name, base),
    kind: group.kind === "workspace" ? "workspace" : "directory",
    directory:
      typeof directory.id === "string" && typeof directory.name === "string"
        ? { id: directory.id, name: directory.name }
        : null,
    role: typeof group.role === "string" ? group.role : null,
    members: typeof group.members === "number" ? group.members : 0,
    people: Array.isArray(group.people)
      ? (group.people as unknown[]).filter((each): each is string => typeof each === "string")
      : undefined,
  };
}

/** Sends a request to a workspace's advanced permissions; undefined while they are off, or for an older server. */
async function whilePermissions(work: () => Promise<unknown>): Promise<unknown> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ServerError && error.status === 404) return undefined;
    throw error;
  }
}

/** The groups a workspace may grant to, by name; undefined while advanced permissions are off. */
export async function workspaceGroups(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<WorkspaceGroup[] | undefined> {
  const answer = await whilePermissions(() =>
    request(fetcher, base, `/api/workspaces/${workspaceId}/groups`, { token }),
  );
  if (answer === undefined) return undefined;
  const list = record(answer).groups;
  return Array.isArray(list) ? list.map((each: unknown) => groupOf(each, base)) : [];
}

/** Makes one of the workspace's own groups, with its members. */
export async function makeGroup(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  name: string,
  members: readonly string[] = [],
): Promise<string> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/groups`, {
      token,
      body: { name: name.trim(), members },
    }),
  );
  return text(answer.id, base);
}

export async function renameGroup(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  groupId: string,
  name: string,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/groups/${groupId}`, {
    method: "PATCH",
    token,
    body: { name: name.trim() },
  });
}

export async function deleteGroup(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  groupId: string,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/groups/${groupId}`, {
    method: "DELETE",
    token,
  });
}

/** Adds a member to one of the workspace's own groups, or takes them out. */
export async function setGroupMember(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  groupId: string,
  userId: string,
  member: boolean,
): Promise<void> {
  await request(
    fetcher,
    base,
    `/api/workspaces/${workspaceId}/groups/${groupId}/members/${userId}`,
    { method: member ? "PUT" : "DELETE", token },
  );
}

/** A group granted a unit, with how many of its members are here; whom, to those with full access. */
export interface UnitGroup {
  readonly id: string;
  readonly name: string;
  readonly kind: "workspace" | "directory";
  readonly level: string;
  readonly members: number;
  readonly people: readonly string[] | undefined;
}

/** The groups granted a teamspace or a shared page; undefined while advanced permissions are off. */
export async function unitGroups(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
): Promise<UnitGroup[] | undefined> {
  const answer = await whilePermissions(() =>
    request(fetcher, base, `/api/workspaces/${workspaceId}/units/${unit}/groups`, { token }),
  );
  if (answer === undefined) return undefined;
  const list = record(answer).groups;
  return Array.isArray(list)
    ? list.map((each: unknown) => {
        const group = groupOf(each, base);
        return { ...group, level: text(record(each).level, base) };
      })
    : [];
}

/** Grants a group a level in a unit, or a new one; or, with none, takes its grant away. */
export async function setGroupGrant(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  groupId: string,
  level: string | null,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/units/${unit}/groups/${groupId}`, {
    method: level === null ? "DELETE" : "PUT",
    token,
    ...(level === null ? {} : { body: { level } }),
  });
}

/** A workspace's sharing domains, as its owners see them (ADR 0089). */
export interface WorkspaceSharing {
  /** Its owners' own domains. */
  readonly domains: readonly string[];
  /** The domains that hold now, or null for anyone. */
  readonly holds: readonly string[] | null;
  /** Who set the domains that hold: its owners, or an instance admin for it or for every workspace. */
  readonly setBy: "owners" | "instance" | "every" | null;
  /** The members whose address is outside the domains that hold. */
  readonly outside: readonly {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly role: string;
    /** Whether their place is their own, which Remove those outside takes. */
    readonly own: boolean;
  }[];
  /** The server's own domains, its single sign-on providers' and directories', to pick from. */
  readonly offered: readonly string[];
}

/** A workspace's sharing domains, for its owners; undefined while advanced permissions are off. */
export async function workspaceSharing(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<WorkspaceSharing | undefined> {
  const answer = await whilePermissions(() =>
    request(fetcher, base, `/api/workspaces/${workspaceId}/sharing`, { token }),
  );
  if (answer === undefined) return undefined;
  const found = record(answer);
  const setBy = found.setBy;
  return {
    domains: domainsOf(found.domains) ?? [],
    holds: domainsOf(found.holds),
    setBy: setBy === "owners" || setBy === "instance" || setBy === "every" ? setBy : null,
    outside: (Array.isArray(found.outside) ? (found.outside as unknown[]) : []).map((each) => {
      const person = record(each);
      return {
        id: text(person.id, base),
        name: text(person.name, base),
        email: text(person.email, base),
        role: text(person.role, base),
        own: person.own !== false,
      };
    }),
    offered: domainsOf(found.offered) ?? [],
  };
}

/** Sets a workspace's own sharing domains, as its owners do; none shares with anyone. */
export async function setWorkspaceDomains(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  domains: readonly string[],
): Promise<readonly string[]> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/sharing`, {
      method: "PUT",
      token,
      body: { domains },
    }),
  );
  return domainsOf(answer.domains) ?? [];
}

/** Removes everyone outside a workspace's domains whose place is their own; gives how many. */
export async function removeOutside(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<number> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/sharing/remove-outside`, {
      token,
      body: {},
    }),
  );
  return typeof answer.removed === "number" ? answer.removed : 0;
}

/** An invitation waiting to be accepted. */
export interface Invitation {
  readonly id: string;
  readonly role: string;
  /** The custom role it gives, on `role` as its base (ADR 0089). */
  readonly customRole: RoleName | null;
  /** The address it is for; none when anyone with its link may accept it. */
  readonly email: string | null;
  readonly expiresAt: string;
}

/** Invites someone to a workspace; gives the invitation and the token its link carries. */
export async function invite(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  role: string,
  email: string,
  customRole: string | null = null,
): Promise<Invitation & { readonly token: string }> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/invitations`, {
      token,
      body: {
        role,
        ...(email.trim() === "" ? {} : { email: email.trim() }),
        ...(customRole === null ? {} : { customRole }),
      },
    }),
  );
  return { ...invitationOf(answer, base), token: text(answer.token, base) };
}

function invitationOf(value: unknown, base: string): Invitation {
  const invitation = record(value);
  return {
    id: text(invitation.id, base),
    role: text(invitation.role, base),
    customRole: roleNameOf(invitation.customRole),
    email: typeof invitation.email === "string" ? invitation.email : null,
    expiresAt: text(invitation.expiresAt, base),
  };
}

/** A workspace's invitations still waiting. */
export async function invitations(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<Invitation[]> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/invitations`, { token }),
  );
  const list = Array.isArray(answer.invitations) ? (answer.invitations as unknown[]) : [];
  return list.map((item) => invitationOf(item, base));
}

/** Withdraws an invitation, so its link no longer works. */
export async function withdrawInvitation(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  await request(fetcher, base, `/api/workspaces/${workspaceId}/invitations/${invitationId}`, {
    method: "DELETE",
    token,
  });
}

/**
 * An invitation's link: the server's address and `/invite`, its token after
 * the `#`, which browsers never send to a server, so no log keeps it.
 */
export function invitationLink(server: string, token: string): string {
  return `${server}/invite#${token}`;
}

/** The server and token of an invitation's link; undefined when the text is not one. */
export function readInvitationLink(
  link: string,
): { readonly server: string; readonly token: string } | undefined {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return undefined;
  }
  const token = url.hash.slice(1);
  const server = serverAddress(url.origin);
  if (
    server === undefined ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname.replace(/\/+$/, "") !== "/invite" ||
    token === ""
  ) {
    return undefined;
  }
  return { server, token };
}

/** What an invitation is to, before it is accepted. */
export interface InvitationOffer {
  readonly workspace: { readonly id: string; readonly name: string };
  readonly role: string;
  /** The custom role it gives, on `role` as its base (ADR 0089). */
  readonly customRole: RoleName | null;
  readonly email: string | null;
  readonly invitedBy: string | null;
}

export async function lookUpInvitation(
  fetcher: Fetch,
  base: string,
  invitationToken: string,
): Promise<InvitationOffer> {
  const answer = record(
    await request(fetcher, base, "/api/invitations/lookup", { body: { token: invitationToken } }),
  );
  const workspace = record(answer.workspace);
  return {
    workspace: { id: text(workspace.id, base), name: text(workspace.name, base) },
    role: text(answer.role, base),
    customRole: roleNameOf(answer.customRole),
    email: typeof answer.email === "string" ? answer.email : null,
    invitedBy: typeof answer.invitedBy === "string" ? answer.invitedBy : null,
  };
}

/**
 * Accepts an invitation: into the account a session signs in, or into a new
 * account, which it then signs in to.
 */
export async function acceptInvitation(
  fetcher: Fetch,
  base: string,
  invitationToken: string,
  as:
    | { readonly session: string }
    | { readonly name: string; readonly email: string; readonly password: string },
): Promise<SignedIn | undefined> {
  const answer = record(
    await request(fetcher, base, "/api/invitations/accept", {
      ...("session" in as ? { token: as.session } : {}),
      body: "session" in as ? { token: invitationToken } : { token: invitationToken, ...as },
    }),
  );
  return "session" in as ? undefined : signedIn(answer, base);
}

/** A role's name as people read it; one this app does not know, as the server gave it. */
export function roleName(role: string): string {
  switch (role) {
    case "owner":
      return t("role_owner");
    case "admin":
      return t("role_admin");
    case "member":
      return t("role_member");
    case "guest":
      return t("role_guest");
    default:
      return role;
  }
}

/** A custom role as a role list offers it: its name, then its base (ADR 0089). */
export function customRoleLabel(role: { readonly name: string; readonly base: string }): string {
  return t("roleCustom", { name: role.name, base: roleName(role.base) });
}

/** A unit the account opens (ADR 0042): General, a teamspace, its private space or a shared page. */
export interface ServerUnit {
  readonly id: string;
  readonly kind: "general" | "team" | "private" | "page";
  readonly level: string;
  readonly name: string | null;
  readonly rootNote: string | null;
  readonly restricted: boolean;
}

/** The units the account opens in a workspace. */
export async function units(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<ServerUnit[]> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/units`, { token }),
  );
  const list = Array.isArray(answer.units) ? (answer.units as unknown[]) : [];
  return list.map((item) => {
    const unit = record(item);
    const kind = text(unit.kind, base);
    return {
      id: text(unit.id, base),
      kind: kind === "team" || kind === "private" || kind === "page" ? kind : "general",
      level: text(unit.level, base),
      name: typeof unit.name === "string" ? unit.name : null,
      rootNote: typeof unit.rootNote === "string" ? unit.rootNote : null,
      restricted: unit.restricted === true,
    };
  });
}

/** Who opens a unit by a grant of their own, and the invitations to it still waiting. */
export interface UnitAccess {
  readonly restricted: boolean;
  readonly grants: readonly {
    readonly user: string;
    readonly name: string;
    readonly email: string;
    readonly level: string;
  }[];
  readonly invitations: readonly Invitation[];
}

export async function unitAccess(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
): Promise<UnitAccess> {
  const answer = record(
    await request(fetcher, base, `/api/workspaces/${workspaceId}/units/${unit}/grants`, { token }),
  );
  const grants = Array.isArray(answer.grants) ? (answer.grants as unknown[]) : [];
  const waiting = Array.isArray(answer.invitations) ? (answer.invitations as unknown[]) : [];
  return {
    restricted: answer.restricted === true,
    grants: grants.map((item) => {
      const grant = record(item);
      return {
        user: text(grant.user, base),
        name: text(grant.name, base),
        email: text(grant.email, base),
        level: text(grant.level, base),
      };
    }),
    invitations: waiting.map((item) => {
      const invitation = record(item);
      return {
        id: text(invitation.id, base),
        role: "guest",
        customRole: null,
        email: typeof invitation.email === "string" ? invitation.email : null,
        expiresAt: text(invitation.expiresAt, base),
      };
    }),
  };
}

/** Sends a request to a workspace's API, as `request` does, with its path after the workspace. */
function workspaceRequest(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  path: string,
  options: { readonly method?: string; readonly body?: unknown } = {},
): Promise<unknown> {
  return request(fetcher, base, `/api/workspaces/${workspaceId}${path}`, { ...options, token });
}

/** Makes a teamspace; its folder takes its name. */
export async function makeTeamspace(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  name: string,
): Promise<string> {
  const answer = record(
    await workspaceRequest(fetcher, base, token, workspaceId, "/teamspaces", { body: { name } }),
  );
  return text(answer.id, base);
}

export async function renameTeamspace(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  name: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/teamspaces/${unit}`, {
    method: "PATCH",
    body: { name },
  });
}

export async function deleteTeamspace(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/teamspaces/${unit}`, {
    method: "DELETE",
  });
}

/** Makes the account's private space, the first time. */
export async function makePrivateSpace(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, "/private", { method: "PUT" });
}

/** Gives a member a level in a unit, or a new one. */
export async function setGrant(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  user: string,
  level: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/units/${unit}/grants/${user}`, {
    method: "PUT",
    body: { level },
  });
}

export async function removeGrant(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  user: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/units/${unit}/grants/${user}`, {
    method: "DELETE",
  });
}

/** A page's share link, as those with full access to it see it (ADR 0071). */
export interface ShareLink {
  readonly id: string;
  readonly url: string;
  readonly level: string;
  readonly password: boolean;
  readonly expiresAt: string | null;
  readonly createdBy: string | null;
  /** Whom it opens for: anyone with it, or someone signed in at the workspace's domains (ADR 0089). */
  readonly audience: "anyone" | "domains";
  /** A link for anyone while its workspace shares within its domains: kept, opening nothing. */
  readonly paused: boolean;
}

function shareLinkOf(value: unknown, base: string): ShareLink {
  const link = record(value);
  return {
    id: text(link.id, base),
    url: text(link.url, base),
    level: text(link.level, base),
    password: link.password === true,
    expiresAt: typeof link.expiresAt === "string" ? link.expiresAt : null,
    createdBy: typeof link.createdBy === "string" ? link.createdBy : null,
    audience: link.audience === "domains" ? "domains" : "anyone",
    paused: link.paused === true,
  };
}

/** A page's share links, and what its workspace's data policy lets them do. */
export async function shareLinks(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
): Promise<{
  readonly links: ShareLink[];
  readonly policy: LinksPolicy;
  /** The domains its workspace shares within, or null for anyone (ADR 0089). */
  readonly domains: readonly string[] | null;
}> {
  const answer = record(
    await workspaceRequest(fetcher, base, token, workspaceId, `/units/${unit}/links`),
  );
  const policy = answer.policy;
  return {
    links: (Array.isArray(answer.links) ? answer.links : []).map((each) => shareLinkOf(each, base)),
    // A server from before data policies lets them do anything.
    policy: policy === "view" || policy === "off" ? policy : "on",
    // One from before sharing domains has none.
    domains: domainsOf(answer.domains),
  };
}

/** Makes a share link to a page shared on its own. */
export async function makeShareLink(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  link: { readonly level: string; readonly expiresAt?: string; readonly password?: string },
): Promise<ShareLink> {
  return shareLinkOf(
    await workspaceRequest(fetcher, base, token, workspaceId, `/units/${unit}/links`, {
      body: link,
    }),
    base,
  );
}

/** Revokes a share link, which ends the visits it started. */
export async function revokeShareLink(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  link: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/units/${unit}/links/${link}`, {
    method: "DELETE",
  });
}

/** Shares a page on its own, with its subpages; gives its unit. */
export async function sharePage(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  note: string,
): Promise<string> {
  const answer = record(
    await workspaceRequest(fetcher, base, token, workspaceId, "/pages", { body: { note } }),
  );
  return text(answer.id, base);
}

export async function restrictPage(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  restricted: boolean,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/pages/${unit}`, {
    method: "PATCH",
    body: { restricted },
  });
}

export async function stopSharingPage(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, `/pages/${unit}`, {
    method: "DELETE",
  });
}

/** Invites a guest to a shared page at a level; gives the token its link carries. */
export async function inviteGuest(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  unit: string,
  level: string,
  email: string,
): Promise<string> {
  const answer = record(
    await workspaceRequest(fetcher, base, token, workspaceId, "/invitations", {
      body: {
        role: "guest",
        unit,
        level,
        ...(email.trim() === "" ? {} : { email: email.trim() }),
      },
    }),
  );
  return text(answer.token, base);
}

/** A level's name as people read it; one this app does not know, as the server gave it. */
export function levelName(level: string): string {
  switch (level) {
    case "full":
      return t("level_full");
    case "edit":
      return t("level_edit");
    case "comment":
      return t("level_comment");
    case "view":
      return t("level_view");
    default:
      return level;
  }
}

/** A mention to tell a server of (ADR 0045): the people a comment on a note mentions. */
export interface MentionNotice {
  readonly note: string;
  readonly thread: string;
  readonly people: readonly string[];
  /** The note's title and the comment, which an encrypted workspace's mentions leave out. */
  readonly title?: string;
  readonly excerpt?: string;
}

/** Tells a workspace's server of a mention, which tells those mentioned who may open the note. */
export async function tellMentioned(
  fetcher: Fetch,
  base: string,
  token: string,
  workspaceId: string,
  notice: MentionNotice,
): Promise<void> {
  await workspaceRequest(fetcher, base, token, workspaceId, "/notifications", {
    body: { kind: "mention", ...notice },
  });
}

/** Something a server told the account of: so far, a mention of them. */
export interface ServerNotification {
  readonly id: string;
  readonly workspace: { readonly id: string; readonly name: string };
  readonly note: string;
  readonly thread: string | undefined;
  readonly title: string | undefined;
  readonly excerpt: string | undefined;
  /** Who mentioned them; undefined once that account is gone. */
  readonly actor: { readonly id: string; readonly name: string } | undefined;
  readonly created: number;
  readonly read: boolean;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The account's latest notifications on a server, and how many are unread. */
export async function serverNotifications(
  fetcher: Fetch,
  base: string,
  token: string,
): Promise<{ notifications: ServerNotification[]; unread: number }> {
  const answer = record(await request(fetcher, base, "/api/notifications", { token }));
  const list = Array.isArray(answer.notifications) ? (answer.notifications as unknown[]) : [];
  return {
    notifications: list.flatMap((item) => {
      const notification = record(item);
      const workspace = record(notification.workspace);
      const actor = record(notification.actor);
      const created = Date.parse(text(notification.created, base));
      // Kinds this app does not know yet are left out.
      if (notification.kind !== "mention" || Number.isNaN(created)) return [];
      return [
        {
          id: text(notification.id, base),
          workspace: { id: text(workspace.id, base), name: text(workspace.name, base) },
          note: text(notification.note, base),
          thread: optionalText(notification.thread),
          title: optionalText(notification.title),
          excerpt: optionalText(notification.excerpt),
          actor:
            typeof actor.id === "string" && typeof actor.name === "string"
              ? { id: actor.id, name: actor.name }
              : undefined,
          created,
          read: notification.read !== null && notification.read !== undefined,
        },
      ];
    }),
    unread: typeof answer.unread === "number" ? answer.unread : 0,
  };
}

/** Marks notifications read: some, or all of them. */
export async function markNotificationsRead(
  fetcher: Fetch,
  base: string,
  token: string,
  ids: readonly string[] | "all",
): Promise<void> {
  await request(fetcher, base, "/api/notifications/read", {
    token,
    body: ids === "all" ? { all: true } : { ids },
  });
}

/** Whether the account is emailed when someone mentions it. */
export async function mentionEmails(fetcher: Fetch, base: string, token: string): Promise<boolean> {
  const answer = record(await request(fetcher, base, "/api/me/notification-settings", { token }));
  return answer.email !== false;
}

export async function setMentionEmails(
  fetcher: Fetch,
  base: string,
  token: string,
  email: boolean,
): Promise<void> {
  await request(fetcher, base, "/api/me/notification-settings", {
    method: "PUT",
    token,
    body: { email },
  });
}
