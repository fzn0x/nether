// Who opens a teamspace or a shared page by a grant of their own (ADR 0042),
// at which level, for someone with full access to it: changing a level,
// taking access back, giving it to another member, and for a page,
// inviting a guest by a link, as the account's roles allow (ADR 0089).
// While advanced permissions are on, groups beside people: each granted
// with how many of its members are here, and a person a group reaches too
// marked so.
import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "./backend.ts";
import { t } from "./messages.ts";
import { type RoleMay, seesMembers } from "./roles.ts";
import { withinDomains } from "./sharingDomains.ts";
import {
  type Member,
  type UnitAccess,
  type UnitGroup,
  type WorkspaceGroup,
  invitationLink,
  inviteGuest,
  levelName,
  members,
  removeGrant,
  setGrant,
  setGroupGrant,
  unitAccess,
  unitGroups,
  workspaceGroups,
} from "./server.ts";
import type { VaultLink } from "./sync.ts";

const levels = ["full", "edit", "comment", "view"] as const;

export function UnitPeople(props: {
  readonly link: VaultLink;
  readonly unit: string;
  readonly kind: "team" | "page";
  /** What the account's roles may do: one that sees no members picks none, and one may invite no guests (ADR 0089). */
  readonly may: RoleMay;
  /** Says what changed, or what went wrong. */
  readonly onStatus: (status: string) => void;
  readonly onError: (error: string) => void;
  /** Tells of each change, as one that adds or takes access. */
  readonly onChanged?: () => void;
  /** Whether advanced permissions are on, so groups are granted beside people (ADR 0089). */
  readonly groups?: boolean;
  /** The domains the workspace shares within, or null for anyone: no one outside them is given access (ADR 0089). */
  readonly domains?: readonly string[] | null;
}) {
  const {
    link,
    unit,
    kind,
    may,
    onStatus,
    onError,
    onChanged,
    groups: groupsOn = false,
    domains = null,
  } = props;
  /** Why someone at an address may not be given access here, refused before it is sent; none when they may. */
  const outsideWhy = (email: string) =>
    withinDomains(email, domains)
      ? undefined
      : t("sharingOutside", { domains: (domains ?? []).join(", ") });
  const sees = seesMembers(may);
  const [access, setAccess] = useState<UnitAccess | undefined>();
  const [everyone, setEveryone] = useState<readonly Member[]>([]);
  const [adding, setAdding] = useState("");
  const [addLevel, setAddLevel] = useState("edit");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestLevel, setGuestLevel] = useState("view");
  const [made, setMade] = useState<string | undefined>();
  const [granted, setGranted] = useState<readonly UnitGroup[]>([]);
  const [grantable, setGrantable] = useState<readonly WorkspaceGroup[]>([]);
  const [addingGroup, setAddingGroup] = useState("");
  const [groupLevel, setGroupLevel] = useState("edit");
  const [busy, setBusy] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const { server, workspaceId } = link;

  const token = useCallback(async () => {
    const found = await backend.serverToken(server);
    if (found === undefined) throw new Error(t("syncSignedOut", { server }));
    return found;
  }, [server]);

  const load = useCallback(async () => {
    const session = await token();
    setAccess(await unitAccess(backend.serverFetch, server, session, workspaceId, unit));
    // A role that sees no members gives no one access, and is not refused the list.
    setEveryone(sees ? await members(backend.serverFetch, server, session, workspaceId) : []);
    if (groupsOn) {
      setGranted((await unitGroups(backend.serverFetch, server, session, workspaceId, unit)) ?? []);
      setGrantable(
        sees
          ? ((await workspaceGroups(backend.serverFetch, server, session, workspaceId)) ?? [])
          : [],
      );
    }
  }, [token, server, workspaceId, unit, sees, groupsOn]);

  useEffect(() => {
    load().catch((reason: unknown) => {
      onError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [load, onError]);

  const act = (work: (session: string) => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    token()
      .then(async (session) => {
        const said = await work(session);
        await load();
        onChanged?.();
        onStatus(said);
      })
      .catch((reason: unknown) => {
        onError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (access === undefined) return null;
  const grantees = new Set(access.grants.map((grant) => grant.user));
  // Guests come by invitation to pages, not to teamspaces.
  const others = everyone.filter(
    (member) => !grantees.has(member.id) && (kind === "page" || member.role !== "guest"),
  );
  const ungranted = grantable.filter((group) => !granted.some((each) => each.id === group.id));
  /** The groups granted here that reach a person too, by name. */
  const through = (user: string) =>
    granted.filter((group) => group.people?.includes(user) === true).map((group) => group.name);

  return (
    <div className="unit-people">
      <ul className="member-list" aria-label={t("unitPeople")}>
        {access.grants.map((grant) => (
          <li key={grant.user}>
            <span className="member-name">
              {grant.name}
              {through(grant.user).length === 0 ? null : (
                <span className="hint">
                  {t("accessThroughGroup", { groups: through(grant.user).join(", ") })}
                </span>
              )}
            </span>
            <span className="hint">{grant.email}</span>
            {withinDomains(grant.email, domains) ? null : (
              <span className="hint">{t("sharingOutsideMark")}</span>
            )}
            <select
              aria-label={t("levelOf", { name: grant.name })}
              value={grant.level}
              disabled={busy}
              onChange={(event) => {
                const level = event.target.value;
                act(async (session) => {
                  await setGrant(
                    backend.serverFetch,
                    server,
                    session,
                    workspaceId,
                    unit,
                    grant.user,
                    level,
                  );
                  return t("levelChanged", { name: grant.name, level: levelName(level) });
                });
              }}
            >
              {levels.map((level) => (
                <option key={level} value={level}>
                  {levelName(level)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="quiet danger"
              disabled={busy}
              onClick={() => {
                act(async (session) => {
                  await removeGrant(
                    backend.serverFetch,
                    server,
                    session,
                    workspaceId,
                    unit,
                    grant.user,
                  );
                  return t("accessRemoved", { name: grant.name });
                });
              }}
            >
              {t("accessRemove", { name: grant.name })}
            </button>
          </li>
        ))}
      </ul>
      {others.length === 0 ? null : (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            const member = others.find((item) => item.id === adding) ?? others[0];
            if (member === undefined) return;
            const why = outsideWhy(member.email);
            if (why !== undefined) {
              onError(why);
              return;
            }
            act(async (session) => {
              await setGrant(
                backend.serverFetch,
                server,
                session,
                workspaceId,
                unit,
                member.id,
                addLevel,
              );
              return t("accessGiven", { name: member.name, level: levelName(addLevel) });
            });
          }}
        >
          <label className="field">
            {t("accessAddWho")}
            <select
              value={adding === "" ? (others[0]?.id ?? "") : adding}
              onChange={(event) => {
                setAdding(event.target.value);
              }}
            >
              {others.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.deactivated
                    ? t("accountDeactivatedName", { name: member.name })
                    : withinDomains(member.email, domains)
                      ? member.name
                      : t("sharingOutsideName", { name: member.name })}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t("accessLevel")}
            <select
              value={addLevel}
              onChange={(event) => {
                setAddLevel(event.target.value);
              }}
            >
              {levels.map((level) => (
                <option key={level} value={level}>
                  {levelName(level)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy}>
            {t("accessAdd")}
          </button>
        </form>
      )}
      {granted.length === 0 ? null : (
        <ul className="member-list" aria-label={t("unitGroups")}>
          {granted.map((group) => (
            <li key={group.id}>
              <span className="member-name">{group.name}</span>
              <span className="hint">{t("groupMembersHere", { count: group.members })}</span>
              <select
                aria-label={t("levelOf", { name: group.name })}
                value={group.level}
                disabled={busy}
                onChange={(event) => {
                  const level = event.target.value;
                  act(async (session) => {
                    await setGroupGrant(
                      backend.serverFetch,
                      server,
                      session,
                      workspaceId,
                      unit,
                      group.id,
                      level,
                    );
                    return t("levelChanged", { name: group.name, level: levelName(level) });
                  });
                }}
              >
                {levels.map((level) => (
                  <option key={level} value={level}>
                    {levelName(level)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="quiet danger"
                disabled={busy}
                onClick={() => {
                  act(async (session) => {
                    await setGroupGrant(
                      backend.serverFetch,
                      server,
                      session,
                      workspaceId,
                      unit,
                      group.id,
                      null,
                    );
                    return t("groupAccessRemoved", { name: group.name });
                  });
                }}
              >
                {t("accessRemove", { name: group.name })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {ungranted.length === 0 ? null : (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            const group = ungranted.find((item) => item.id === addingGroup) ?? ungranted[0];
            if (group === undefined) return;
            act(async (session) => {
              await setGroupGrant(
                backend.serverFetch,
                server,
                session,
                workspaceId,
                unit,
                group.id,
                groupLevel,
              );
              return t("accessGiven", { name: group.name, level: levelName(groupLevel) });
            });
          }}
        >
          <label className="field">
            {t("groupAddWho")}
            <select
              value={
                ungranted.some((item) => item.id === addingGroup)
                  ? addingGroup
                  : (ungranted[0]?.id ?? "")
              }
              onChange={(event) => {
                setAddingGroup(event.target.value);
              }}
            >
              {ungranted.map((group) => (
                <option key={group.id} value={group.id}>
                  {t("groupWithMembers", { name: group.name, count: group.members })}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t("accessLevel")}
            <select
              value={groupLevel}
              onChange={(event) => {
                setGroupLevel(event.target.value);
              }}
            >
              {levels.map((level) => (
                <option key={level} value={level}>
                  {levelName(level)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy}>
            {t("groupAdd")}
          </button>
        </form>
      )}
      {kind === "page" && may.guests ? (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            // While the workspace has domains, a guest is invited by an address at them.
            if (domains !== null) {
              const why =
                guestEmail.trim() === ""
                  ? t("sharingNameAddress", { domains: domains.join(", ") })
                  : outsideWhy(guestEmail);
              if (why !== undefined) {
                onError(why);
                return;
              }
            }
            act(async (session) => {
              const invited = await inviteGuest(
                backend.serverFetch,
                server,
                session,
                workspaceId,
                unit,
                guestLevel,
                guestEmail,
              );
              setMade(invitationLink(server, invited));
              setGuestEmail("");
              return t("guestInvited");
            });
          }}
        >
          <label className="field">
            {t("guestEmail")}
            <input
              type="email"
              autoComplete="off"
              value={guestEmail}
              onChange={(event) => {
                setGuestEmail(event.target.value);
              }}
            />
          </label>
          <label className="field">
            {t("accessLevel")}
            <select
              value={guestLevel}
              onChange={(event) => {
                setGuestLevel(event.target.value);
              }}
            >
              {levels.map((level) => (
                <option key={level} value={level}>
                  {levelName(level)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy}>
            {t("guestInvite")}
          </button>
          {made === undefined ? null : (
            <label className="field">
              {t("membersInviteLink")}
              <input
                ref={linkField}
                type="text"
                readOnly
                value={made}
                onFocus={(event) => {
                  event.target.select();
                }}
              />
            </label>
          )}
          {access.invitations.length === 0 ? null : (
            <p className="hint">{t("guestWaiting", { count: access.invitations.length })}</p>
          )}
        </form>
      ) : null}
    </div>
  );
}
