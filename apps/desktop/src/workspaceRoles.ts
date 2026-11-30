// What the account's roles may do in the workspace a vault syncs with (ADR
// 0089), as its apps keep to it: the server gives it in /api/me, and the
// vault keeps the last answer, as it keeps its data policy, for when the
// server cannot be reached. The app offers only what it allows; the server
// decides every action, and refuses one an app offers anyway, as an older
// app's. It is asked as the vault opens linked, and again whenever sync
// connects anew, as it does once the server closes its connections for a
// changed role.
import type { Vault } from "@nether/storage";
import { useEffect, useRef, useState } from "react";
import { backend } from "./backend.ts";
import { type HeldRole, type RoleMay, readMay, unknownMay } from "./roles.ts";
import { type Workspace, account, domainsOf } from "./server.ts";
import type { VaultLink } from "./sync.ts";

const rolesKey = "roles.workspace";

/** How long after an answer a new connection asks nothing more. */
const recentFor = 10_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** What the account may do in a workspace, and the custom roles that give it. */
export interface WorkspaceRoles {
  readonly may: RoleMay;
  /** The custom roles that hold for the account there, its own and its groups'. */
  readonly customRoles: readonly HeldRole[];
  /** Whether the server's advanced permissions are on, so the workspace has custom roles. */
  readonly permissions: boolean;
  /** The domains it shares within, or null for anyone: what is offered outside them is refused before it is sent. */
  readonly sharingDomains: readonly string[] | null;
}

/** With no word from the server: everything offered, for it to refuse. */
export const noWord: WorkspaceRoles = {
  may: unknownMay,
  customRoles: [],
  permissions: false,
  sharingDomains: null,
};

/** What the app holds to before the server or the vault says: everything, not yet known. */
const unknown = { ...noWord, known: false };

/** What the workspace's server last said, by workspace; undefined when it has not. */
export async function knownRoles(
  vault: Vault,
  workspaceId: string,
): Promise<WorkspaceRoles | undefined> {
  const bytes = await vault.settings.setting(rolesKey);
  if (bytes === undefined) return undefined;
  try {
    const value = JSON.parse(decoder.decode(bytes)) as {
      workspace?: unknown;
      may?: unknown;
      customRoles?: unknown;
      permissions?: unknown;
      sharingDomains?: unknown;
    };
    if (value.workspace !== workspaceId) return undefined;
    return {
      may: readMay(value.may, unknownMay),
      customRoles: Array.isArray(value.customRoles) ? (value.customRoles as HeldRole[]) : [],
      permissions: value.permissions === true,
      sharingDomains: domainsOf(value.sharingDomains),
    };
  } catch {
    return undefined;
  }
}

export async function keepRoles(
  vault: Vault,
  workspaceId: string,
  roles: WorkspaceRoles,
): Promise<void> {
  await vault.settings.setSetting(
    rolesKey,
    encoder.encode(JSON.stringify({ workspace: workspaceId, ...roles })),
  );
}

/** What /api/me says of the account's roles in a workspace, as the vault keeps it. */
export function rolesOf(workspace: Workspace, permissions: boolean): WorkspaceRoles {
  return {
    may: workspace.may,
    customRoles: workspace.customRoles,
    permissions,
    sharingDomains: workspace.sharingDomains,
  };
}

/** What the workspace's server says now, kept; undefined when it cannot say. */
async function askServer(vault: Vault, link: VaultLink): Promise<WorkspaceRoles | undefined> {
  const token = await backend.serverToken(link.server);
  if (token === undefined) return undefined;
  const found = await account(backend.serverFetch, link.server, token);
  const workspace = found.workspaces.find((each) => each.id === link.workspaceId);
  if (workspace === undefined) return undefined;
  const roles = rolesOf(workspace, found.permissions);
  await keepRoles(vault, link.workspaceId, roles);
  return roles;
}

/**
 * What the account may do in the workspace the vault syncs with: what the
 * server last said at once, then what it says now; with no link, or no word
 * ever, everything. It is asked as the vault opens, and again each time
 * `connected`, whether sync is connected, becomes so, unless it answered
 * moments before. `known` is whether the server has said, now or before.
 */
export function useWorkspaceRoles(
  vault: Vault | undefined,
  link: VaultLink | undefined,
  connected: boolean,
  ask: (vault: Vault, link: VaultLink) => Promise<WorkspaceRoles | undefined> = askServer,
): WorkspaceRoles & { readonly known: boolean } {
  const [roles, setRoles] = useState<WorkspaceRoles & { readonly known: boolean }>(unknown);
  // Each time sync connects anew, as after the server closed its connections for a changed role.
  const [connects, setConnects] = useState(0);
  const wasConnected = useRef(connected);
  // When the server last answered, so a connection right after it asks nothing more.
  const answeredAt = useRef(0);
  const linkNow = useRef(link);
  linkNow.current = link;
  // Whether the server answered for the vault open now, after which what it kept does not hold.
  const answered = useRef(false);
  const server = link?.server;
  const workspaceId = link?.workspaceId;

  useEffect(() => {
    setRoles(unknown);
    answered.current = false;
    const linked = linkNow.current;
    if (vault === undefined || linked === undefined) return;
    let current = true;
    void knownRoles(vault, linked.workspaceId).then((kept) => {
      if (current && kept !== undefined && !answered.current) setRoles({ ...kept, known: true });
    });
    return () => {
      current = false;
    };
  }, [vault, server, workspaceId]);

  useEffect(() => {
    if (connected && !wasConnected.current) setConnects((value) => value + 1);
    wasConnected.current = connected;
  }, [connected]);

  useEffect(() => {
    answeredAt.current = 0;
  }, [vault, server, workspaceId]);

  useEffect(() => {
    const linked = linkNow.current;
    if (vault === undefined || linked === undefined) return;
    if (Date.now() - answeredAt.current < recentFor) return;
    let current = true;
    ask(vault, linked).then(
      (now) => {
        if (current && now !== undefined) {
          answered.current = true;
          answeredAt.current = Date.now();
          setRoles({ ...now, known: true });
        }
      },
      // What it last said holds.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [vault, server, workspaceId, connects, ask]);

  return roles;
}
