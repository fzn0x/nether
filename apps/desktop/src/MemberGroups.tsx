// A workspace's groups, in the Members dialog (ADR 0089): its own, which a
// role that manages members makes, renames and deletes, and whose members
// it adds and takes out; and a directory's groups placed in it or offered
// to it for access alone, with how many of their members are here. A group
// is granted teamspaces and pages in the Share and Spaces dialogs.
import { useState } from "react";
import { backend } from "./backend.ts";
import { t } from "./messages.ts";
import {
  type Member,
  type WorkspaceGroup,
  deleteGroup,
  makeGroup,
  renameGroup,
  roleName,
  setGroupMember,
} from "./server.ts";
import type { VaultLink } from "./sync.ts";

/** What a group is, as the list says beside its name. */
function describe(group: WorkspaceGroup): string {
  if (group.kind === "workspace") return t("groupOwnMembers", { count: group.members });
  const directory = group.directory?.name ?? "";
  return group.role === null
    ? t("groupDirectoryOffered", { directory, count: group.members })
    : t("groupDirectoryPlaces", { directory, role: roleName(group.role), count: group.members });
}

/** One of the workspace's own groups, opened to manage it. */
function ManagedGroup(props: {
  readonly group: WorkspaceGroup;
  readonly people: readonly Member[];
  readonly busy: boolean;
  readonly act: (work: () => Promise<string>) => void;
  readonly change: {
    readonly rename: (name: string) => Promise<void>;
    readonly remove: () => Promise<void>;
    readonly member: (user: string, member: boolean) => Promise<void>;
  };
}) {
  const { group, people, busy, act, change } = props;
  const [name, setName] = useState(group.name);
  const [adding, setAdding] = useState("");
  const inGroup = new Set(group.people ?? []);
  const members = people.filter((person) => inGroup.has(person.id));
  const others = people.filter((person) => !inGroup.has(person.id));
  const prefix = `group-${group.id}`;
  return (
    <section aria-labelledby={`${prefix}-title`}>
      <h4 id={`${prefix}-title`}>{group.name}</h4>
      <ul className="member-list" aria-label={t("groupMembersOf", { name: group.name })}>
        {members.map((person) => (
          <li key={person.id}>
            <span className="member-name">{person.name}</span>
            <span className="hint">{person.email}</span>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => {
                act(async () => {
                  await change.member(person.id, false);
                  return t("groupMemberRemoved", { person: person.name, name: group.name });
                });
              }}
            >
              {t("groupMemberRemove", { person: person.name, name: group.name })}
            </button>
          </li>
        ))}
      </ul>
      {others.length === 0 ? null : (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            const person = others.find((each) => each.id === adding) ?? others[0];
            if (person === undefined) return;
            act(async () => {
              await change.member(person.id, true);
              return t("groupMemberAdded", { person: person.name, name: group.name });
            });
          }}
        >
          <label className="field">
            {t("groupMemberWho")}
            <select
              value={others.some((each) => each.id === adding) ? adding : (others[0]?.id ?? "")}
              onChange={(event) => {
                setAdding(event.target.value);
              }}
            >
              {others.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy}>
            {t("groupMemberAdd", { name: group.name })}
          </button>
        </form>
      )}
      <form
        className="unit-add"
        onSubmit={(event) => {
          event.preventDefault();
          act(async () => {
            await change.rename(name);
            return t("groupRenamed", { name: name.trim() });
          });
        }}
      >
        <label className="field">
          {t("groupRename")}
          <input
            type="text"
            required
            maxLength={100}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <button type="submit" disabled={busy}>
          {t("groupRenameDo")}
        </button>
      </form>
      <button
        type="button"
        className="quiet danger"
        disabled={busy}
        onClick={() => {
          act(async () => {
            await change.remove();
            return t("groupDeleted", { name: group.name });
          });
        }}
      >
        {t("groupDelete", { name: group.name })}
      </button>
    </section>
  );
}

/** The Groups section of the Members dialog, while advanced permissions are on. */
export function MemberGroups(props: {
  readonly link: VaultLink;
  readonly groups: readonly WorkspaceGroup[];
  /** The workspace's members, whom its own groups are made of. */
  readonly people: readonly Member[];
  /** Whether the account's role manages members, and so the workspace's own groups. */
  readonly manages: boolean;
  readonly busy: boolean;
  /** Runs a change, saying what it came to; the dialog shows its failure. */
  readonly act: (work: () => Promise<string>) => void;
  readonly token: () => Promise<string>;
}) {
  const { link, groups, people, manages, busy, act, token } = props;
  const [managing, setManaging] = useState<string | undefined>();
  const [name, setName] = useState("");
  const { server, workspaceId } = link;
  const managed = groups.find((group) => group.id === managing && group.kind === "workspace");

  return (
    <section aria-labelledby="groups-title">
      <h3 id="groups-title">{t("groupsTitle")}</h3>
      {groups.length === 0 ? (
        <p className="hint">{t("groupsNone")}</p>
      ) : (
        <ul className="member-list" aria-label={t("groupsTitle")}>
          {groups.map((group) => (
            <li key={group.id}>
              <span className="member-name">{group.name}</span>
              <span className="hint">{describe(group)}</span>
              {manages && group.kind === "workspace" ? (
                <button
                  type="button"
                  className="quiet"
                  aria-expanded={managing === group.id}
                  onClick={() => {
                    setManaging(managing === group.id ? undefined : group.id);
                  }}
                >
                  {t("groupManage", { name: group.name })}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {managed === undefined ? null : (
        <ManagedGroup
          // A group opened anew starts its fields afresh.
          key={managed.id}
          group={managed}
          people={people}
          busy={busy}
          act={act}
          change={{
            rename: async (next) => {
              await renameGroup(
                backend.serverFetch,
                server,
                await token(),
                workspaceId,
                managed.id,
                next,
              );
            },
            remove: async () => {
              await deleteGroup(
                backend.serverFetch,
                server,
                await token(),
                workspaceId,
                managed.id,
              );
              setManaging(undefined);
            },
            member: async (user, member) => {
              await setGroupMember(
                backend.serverFetch,
                server,
                await token(),
                workspaceId,
                managed.id,
                user,
                member,
              );
            },
          }}
        />
      )}
      {manages ? (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            const chosen = name.trim();
            act(async () => {
              await makeGroup(backend.serverFetch, server, await token(), workspaceId, chosen);
              setName("");
              return t("groupMade", { name: chosen });
            });
          }}
        >
          <label className="field">
            {t("groupsNew")}
            <input
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
          <button type="submit" disabled={busy}>
            {t("groupMake")}
          </button>
        </form>
      ) : null}
    </section>
  );
}
