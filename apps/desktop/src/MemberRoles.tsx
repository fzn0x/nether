// A workspace's custom roles, for its owners (ADR 0089): each with how many
// hold it and the built-in role it acts as while advanced permissions are
// off; made, changed and deleted in a form of its ten settings, which
// starts from its base. The form keeps the settings together as the server
// asks: lowering At most below full access turns off what takes full access
// somewhere, and General goes no higher than At most.
import { useState } from "react";
import { backend } from "./backend.ts";
import { type MessageKey, t } from "./messages.ts";
import { type RoleMay, type Switch, builtInMay, heldTogether, settingValues } from "./roles.ts";
import {
  type CustomBase,
  type CustomRole,
  changeRole,
  customBases,
  deleteRole,
  levelName,
  makeRole,
  roleName,
} from "./server.ts";
import type { VaultLink } from "./sync.ts";

/** What a custom role acts as while advanced permissions are off, said beside it. */
export function actsAs(base: CustomBase): string {
  return t(
    base === "admin" ? "roleOffAdmin" : base === "member" ? "roleOffMember" : "roleOffGuest",
  );
}

/** A custom role as a role list offers it: its name, then its base. */
export function customRoleLabel(role: { readonly name: string; readonly base: string }): string {
  return t("roleCustom", { name: role.name, base: roleName(role.base) });
}

/** A level as General's list names it, none for General not opened. */
function levelOption(value: string): string {
  return value === "none" ? t("roleGeneralNone") : levelName(value);
}

const teamspaceNames: Readonly<Record<RoleMay["teamspaces"], MessageKey>> = {
  none: "roleTeamspacesNone",
  join: "roleTeamspacesJoin",
  make: "roleTeamspacesMake",
};

const memberNames: Readonly<Record<RoleMay["members"], MessageKey>> = {
  none: "roleMembersNone",
  see: "roleMembersSee",
  invite: "roleMembersInvite",
  manage: "roleMembersManage",
};

const switchNames: Readonly<Record<Switch, MessageKey>> = {
  privateSpace: "rolePrivateSpace",
  guests: "roleGuests",
  shareLinks: "roleShareLinks",
  publishing: "rolePublishing",
  export: "roleExport",
  workspace: "roleWorkspace",
};

/** The switches that take full access somewhere, off below it. */
const takesFull: readonly Switch[] = ["guests", "shareLinks", "publishing"];

const rank = (values: readonly string[], value: string) => values.indexOf(value);

/** What the form holds: a role being made, or one being changed. */
type Draft =
  | {
      readonly kind: "new";
      readonly name: string;
      readonly base: CustomBase;
      readonly settings: RoleMay;
    }
  | {
      readonly kind: "change";
      readonly role: CustomRole;
      readonly name: string;
      readonly settings: RoleMay;
    };

function RoleForm(props: {
  readonly draft: Draft;
  readonly busy: boolean;
  readonly onDraft: (draft: Draft) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}) {
  const { draft, busy, onDraft, onSave, onCancel } = props;
  const { settings } = draft;
  const set = (next: Partial<RoleMay>) => {
    onDraft({ ...draft, settings: heldTogether({ ...settings, ...next }) });
  };
  const belowFull = settings.atMost !== "full";
  const id = draft.kind === "new" ? "role-new" : `role-${draft.role.id}`;
  return (
    <form
      className="member-invite role-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <fieldset disabled={busy}>
        <legend>
          {draft.kind === "new" ? t("rolesNew") : t("rolesChange", { name: draft.role.name })}
        </legend>
        <label className="field">
          {t("roleNameField")}
          <input
            type="text"
            required
            maxLength={60}
            value={draft.name}
            onChange={(event) => {
              onDraft({ ...draft, name: event.target.value });
            }}
          />
        </label>
        {draft.kind === "new" ? (
          <label className="field">
            {t("roleBase")}
            <select
              value={draft.base}
              aria-describedby={`${id}-base-hint`}
              onChange={(event) => {
                const base = customBases.find((each) => each === event.target.value) ?? "member";
                onDraft({ ...draft, base, settings: builtInMay[base] });
              }}
            >
              {customBases.map((base) => (
                <option key={base} value={base}>
                  {roleName(base)}
                </option>
              ))}
            </select>
            <span id={`${id}-base-hint`} className="hint">
              {actsAs(draft.base)}
            </span>
          </label>
        ) : (
          <p className="hint">{actsAs(draft.role.base)}</p>
        )}
        <label className="field">
          {t("roleGeneral")}
          <select
            value={settings.general}
            onChange={(event) => {
              const general = settingValues.general.find((each) => each === event.target.value);
              if (general !== undefined) set({ general });
            }}
          >
            {settingValues.general.map((value) => (
              <option
                key={value}
                value={value}
                disabled={
                  rank(settingValues.general, value) > rank(settingValues.general, settings.atMost)
                }
              >
                {levelOption(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("roleAtMost")}
          <select
            value={settings.atMost}
            aria-describedby={`${id}-most-hint`}
            onChange={(event) => {
              const atMost = settingValues.atMost.find((each) => each === event.target.value);
              if (atMost !== undefined) set({ atMost });
            }}
          >
            {settingValues.atMost.map((value) => (
              <option key={value} value={value}>
                {levelName(value)}
              </option>
            ))}
          </select>
          <span id={`${id}-most-hint`} className="hint">
            {t("roleAtMostHint")}
          </span>
        </label>
        <label className="field">
          {t("roleTeamspaces")}
          <select
            value={settings.teamspaces}
            onChange={(event) => {
              const teamspaces = settingValues.teamspaces.find(
                (each) => each === event.target.value,
              );
              if (teamspaces !== undefined) set({ teamspaces });
            }}
          >
            {settingValues.teamspaces.map((value) => (
              <option key={value} value={value} disabled={value === "make" && belowFull}>
                {t(teamspaceNames[value])}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("roleMembers")}
          <select
            value={settings.members}
            onChange={(event) => {
              const members = settingValues.members.find((each) => each === event.target.value);
              if (members !== undefined) set({ members });
            }}
          >
            {settingValues.members.map((value) => (
              <option key={value} value={value}>
                {t(memberNames[value])}
              </option>
            ))}
          </select>
        </label>
        {(Object.keys(switchNames) as Switch[]).map((name) => (
          <label key={name} className="field-check">
            <input
              type="checkbox"
              checked={settings[name]}
              disabled={belowFull && takesFull.includes(name)}
              onChange={(event) => {
                set({ [name]: event.target.checked });
              }}
            />
            {t(switchNames[name])}
          </label>
        ))}
        {belowFull ? <p className="hint">{t("roleBelowFull")}</p> : null}
        <span className="field-actions">
          <button type="submit" className="primary">
            {draft.kind === "new" ? t("roleMake") : t("roleSave")}
          </button>
          <button type="button" className="quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
        </span>
      </fieldset>
    </form>
  );
}

/** The owners' Roles section of the Members dialog. */
export function MemberRoles(props: {
  readonly link: VaultLink;
  readonly roles: readonly CustomRole[];
  readonly busy: boolean;
  /** Runs a change, saying what it came to; the dialog shows its failure. */
  readonly act: (work: () => Promise<string>) => void;
  /** The account's session on the server. */
  readonly token: () => Promise<string>;
}) {
  const { link, roles, busy, act, token } = props;
  const [draft, setDraft] = useState<Draft | undefined>();
  const { server, workspaceId } = link;

  const save = () => {
    if (draft === undefined) return;
    const name = draft.name.trim();
    act(async () => {
      if (draft.kind === "new") {
        await makeRole(backend.serverFetch, server, await token(), workspaceId, {
          name,
          base: draft.base,
          settings: draft.settings,
        });
        setDraft(undefined);
        return t("roleMade", { name });
      }
      await changeRole(backend.serverFetch, server, await token(), workspaceId, draft.role.id, {
        name,
        settings: draft.settings,
      });
      setDraft(undefined);
      return t("roleChanged", { name });
    });
  };

  return (
    <section aria-labelledby="roles-title">
      <h3 id="roles-title">{t("rolesTitle")}</h3>
      {roles.length === 0 ? (
        <p className="hint">{t("rolesNone")}</p>
      ) : (
        <ul className="member-list" aria-label={t("rolesTitle")}>
          {roles.map((role) => (
            <li key={role.id}>
              <span className="member-name">
                {role.name}
                <span className="hint">{actsAs(role.base)}</span>
              </span>
              <span className="hint">
                {t("rolesHeld", { members: role.members, groups: role.groups })}
              </span>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  setDraft({ kind: "change", role, name: role.name, settings: role.settings });
                }}
              >
                {t("rolesChange", { name: role.name })}
              </button>
              <button
                type="button"
                className="quiet danger"
                disabled={busy}
                onClick={() => {
                  act(async () => {
                    await deleteRole(
                      backend.serverFetch,
                      server,
                      await token(),
                      workspaceId,
                      role.id,
                    );
                    if (draft?.kind === "change" && draft.role.id === role.id) setDraft(undefined);
                    return t("roleDeleted", { name: role.name });
                  });
                }}
              >
                {t("rolesDelete", { name: role.name })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {draft === undefined ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setDraft({ kind: "new", name: "", base: "member", settings: builtInMay.member });
          }}
        >
          {t("rolesNew")}
        </button>
      ) : (
        <RoleForm
          draft={draft}
          busy={busy}
          onDraft={setDraft}
          onSave={save}
          onCancel={() => {
            setDraft(undefined);
          }}
        />
      )}
    </section>
  );
}
