// What a role may do in a workspace (ADR 0089), as the apps read it: ten
// settings, which each built-in role fixes and a workspace's custom role
// sets from its base. The server gives an account's in /api/me, as `may`,
// and decides every action; the apps offer only what it allows.

/** Each setting's values, from the least to the most. */
export const settingValues = {
  general: ["none", "view", "comment", "edit", "full"],
  atMost: ["view", "comment", "edit", "full"],
  teamspaces: ["none", "join", "make"],
  members: ["none", "see", "invite", "manage"],
} as const;

/** The settings that are on or off. */
export const switches = [
  "privateSpace",
  "guests",
  "shareLinks",
  "publishing",
  "export",
  "workspace",
] as const;

export type Switch = (typeof switches)[number];

/** What a role may do. */
export interface RoleMay {
  /** The level at which General opens; none, it is not opened. */
  readonly general: (typeof settingValues.general)[number];
  /** The highest level anything opens at, a private space aside. */
  readonly atMost: (typeof settingValues.atMost)[number];
  readonly teamspaces: (typeof settingValues.teamspaces)[number];
  readonly privateSpace: boolean;
  readonly members: (typeof settingValues.members)[number];
  readonly guests: boolean;
  readonly shareLinks: boolean;
  readonly publishing: boolean;
  readonly export: boolean;
  /** The workspace's settings, its publishing switch, all its sites and its webhooks. */
  readonly workspace: boolean;
}

const owner: RoleMay = {
  general: "full",
  atMost: "full",
  teamspaces: "make",
  privateSpace: true,
  members: "manage",
  guests: true,
  shareLinks: true,
  publishing: true,
  export: true,
  workspace: true,
};

/** The built-in roles' settings, which give what each has always given. */
export const builtInMay: Readonly<Record<"owner" | "admin" | "member" | "guest", RoleMay>> = {
  owner,
  admin: owner,
  member: { ...owner, members: "see", workspace: false },
  guest: {
    ...owner,
    general: "none",
    teamspaces: "none",
    privateSpace: false,
    members: "none",
    workspace: false,
  },
};

/** A built-in role's settings by its name; a name this app does not know, a guest's. */
export function mayOf(role: string): RoleMay {
  return role === "owner" || role === "admin" || role === "member"
    ? builtInMay[role]
    : builtInMay.guest;
}

/** Settings as a server gives them: each missing, or not one of its values, taken from `fallback`. */
export function readMay(value: unknown, fallback: RoleMay): RoleMay {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fallback;
  const given = value as Readonly<Record<string, unknown>>;
  const pick = <T extends string>(values: readonly T[], key: keyof RoleMay, kept: T): T =>
    (values as readonly unknown[]).includes(given[key]) ? (given[key] as T) : kept;
  const flag = (key: Switch): boolean =>
    typeof given[key] === "boolean" ? given[key] : fallback[key];
  return {
    general: pick(settingValues.general, "general", fallback.general),
    atMost: pick(settingValues.atMost, "atMost", fallback.atMost),
    teamspaces: pick(settingValues.teamspaces, "teamspaces", fallback.teamspaces),
    privateSpace: flag("privateSpace"),
    members: pick(settingValues.members, "members", fallback.members),
    guests: flag("guests"),
    shareLinks: flag("shareLinks"),
    publishing: flag("publishing"),
    export: flag("export"),
    workspace: flag("workspace"),
  };
}

function rank(values: readonly string[], value: string): number {
  return values.indexOf(value);
}

/** Whether `have` is at least `give` in every setting: whoever has it may give it, as the server checks. */
export function covers(have: RoleMay, give: RoleMay): boolean {
  return (
    rank(settingValues.general, have.general) >= rank(settingValues.general, give.general) &&
    rank(settingValues.atMost, have.atMost) >= rank(settingValues.atMost, give.atMost) &&
    rank(settingValues.teamspaces, have.teamspaces) >=
      rank(settingValues.teamspaces, give.teamspaces) &&
    rank(settingValues.members, have.members) >= rank(settingValues.members, give.members) &&
    switches.every((name) => have[name] || !give[name])
  );
}

/**
 * Settings that hold together, as the server asks: General no higher than
 * At most, and below full access nothing that takes full access somewhere,
 * making teamspaces, inviting guests, share links and publishing.
 */
export function heldTogether(settings: RoleMay): RoleMay {
  const general =
    rank(settingValues.general, settings.general) > rank(settingValues.general, settings.atMost)
      ? settings.atMost
      : settings.general;
  if (settings.atMost === "full") return { ...settings, general };
  return {
    ...settings,
    general,
    teamspaces: settings.teamspaces === "make" ? "join" : settings.teamspaces,
    guests: false,
    shareLinks: false,
    publishing: false,
  };
}

/** What a role may do while nothing is known of it: everything, for the server to refuse. */
export const unknownMay: RoleMay = owner;

/** Whether the role sees who else is in the workspace. */
export function seesMembers(may: RoleMay): boolean {
  return may.members !== "none";
}

/** Whether the role invites members and admins. */
export function invitesMembers(may: RoleMay): boolean {
  return may.members === "invite" || may.members === "manage";
}

/** A custom role that holds for an account: its own, or one a group gives it. */
export interface HeldRole {
  readonly id: string;
  readonly name: string;
  readonly group: { readonly id: string; readonly name: string } | null;
}

/** A custom role, as a member or an invitation names it. */
export interface RoleName {
  readonly id: string;
  readonly name: string;
}

/** A role list's value for a role: built in, or a custom role on it as its base. */
export function choiceOf(role: string, customRole: string | null): string {
  return customRole === null ? role : `${role}:${customRole}`;
}

/** The role a role list's value gives, and its custom role, if one. */
export function readChoice(value: string): {
  readonly role: string;
  readonly customRole: string | null;
} {
  const [role = "member", customRole] = value.split(":");
  return { role, customRole: customRole ?? null };
}
