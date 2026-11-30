// The members of the workspace the vault syncs with: who is in it, at which
// role, and for those whose role manages them, changing roles, removing
// members and inviting people by a link. Anyone may leave, after which the
// vault keeps its notes and syncs no more. An account a directory
// deactivated is marked (ADR 0085). While advanced permissions are on, the
// role lists hold the workspace's custom roles, each with its base, and its
// owners make, change and delete them under Roles, and its groups are
// under Groups (ADR 0089). What the account's roles may do decides what is
// offered, as the server decides. While the workspace shares only within
// its domains, those outside them are marked, an invitation names an address
// at them, and its owners set the domains under Sharing.
import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "./backend.ts";
import { t } from "./messages.ts";
import { MemberGroups } from "./MemberGroups.tsx";
import { MemberRoles } from "./MemberRoles.tsx";
import { MemberSharing } from "./MemberSharing.tsx";
import {
  type RoleMay,
  builtInMay,
  choiceOf,
  covers,
  invitesMembers,
  readChoice,
  seesMembers,
} from "./roles.ts";
import {
  type CustomRole,
  type Invitation,
  type Member,
  type WorkspaceGroup,
  type WorkspaceSharing,
  customRoleLabel,
  customRoles,
  invitationLink,
  invitations,
  invite,
  members,
  removeMember,
  roleName,
  setMemberRole,
  withdrawInvitation,
  workspaceGroups,
  workspaceSharing,
} from "./server.ts";
import { withinDomains } from "./sharingDomains.ts";
import { type VaultLink, hostOf } from "./sync.ts";
import { useModal } from "./useModal.ts";
import type { WorkspaceRoles } from "./workspaceRoles.ts";

const roles = ["owner", "admin", "member", "guest"] as const;
type Role = (typeof roles)[number];

/** A role as a list offers it: built in, or a custom role on its base. */
interface Choice {
  readonly value: string;
  readonly label: string;
}

/** Whether one at `actor`, who may do `may`, gives the built-in role `role`: no more than they have. */
function gives(actor: string, may: RoleMay, settings: RoleMay): boolean {
  return actor === "owner" || covers(may, settings);
}

/**
 * The roles one at `actor` may give someone at `target`, none below what
 * the member's groups give, which is their directory's to change; none
 * when they may not change it. Those whose role manages members, as an
 * admin's does, move members and guests; owners anyone.
 */
function rolesFor(
  actor: string,
  may: RoleMay,
  target: string,
  groupRole: string | undefined,
  custom: readonly CustomRole[],
): Choice[] {
  const floor = groupRole === undefined ? roles.length : roles.indexOf(groupRole as Role);
  let allowed: readonly Role[] = [];
  if (actor === "owner") allowed = roles;
  else if (may.members === "manage" && (target === "member" || target === "guest")) {
    allowed = ["member", "guest"];
  }
  const kept = allowed.filter((role) => roles.indexOf(role) <= floor);
  return [
    ...kept
      .filter((role) => gives(actor, may, builtInMay[role]))
      .map((role) => ({ value: role, label: roleName(role) })),
    ...custom
      .filter((role) => kept.includes(role.base) && gives(actor, may, role.settings))
      .map((role) => ({ value: choiceOf(role.base, role.id), label: customRoleLabel(role) })),
  ];
}

/** Whether one at `actor` may remove someone at `target`. */
function removes(actor: string, may: RoleMay, target: string): boolean {
  return (
    actor === "owner" || (may.members === "manage" && (target === "member" || target === "guest"))
  );
}

/** The roles one may invite to: members and admins, no more than their own. */
function invitesTo(actor: string, may: RoleMay, custom: readonly CustomRole[]): Choice[] {
  const built: readonly ("member" | "admin")[] = ["member", "admin"];
  return [
    ...built
      .filter((role) => gives(actor, may, builtInMay[role]))
      .map((role) => ({ value: role, label: roleName(role) })),
    ...custom
      .filter((role) => role.base !== "guest" && gives(actor, may, role.settings))
      .map((role) => ({ value: choiceOf(role.base, role.id), label: customRoleLabel(role) })),
  ];
}

/** A group that gives a member a place, as the list names it: with its custom role, if one. */
function groupLabel(group: Member["groups"][number]): string {
  return group.customRole === null ? group.name : `${group.name} (${group.customRole.name})`;
}

const expiry = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function MembersDialog(props: {
  readonly link: VaultLink;
  /** What the account's roles may do in the workspace, as its server last said. */
  readonly roles: WorkspaceRoles;
  /** After the account leaves the workspace: the vault stops syncing. */
  readonly onLeft: () => void;
  readonly onClose: () => void;
}) {
  const { link, roles: mine, onLeft, onClose } = props;
  const [me, setMe] = useState<string | undefined>();
  const [list, setList] = useState<readonly Member[] | undefined>();
  const [waiting, setWaiting] = useState<readonly Invitation[]>([]);
  const [custom, setCustom] = useState<readonly CustomRole[] | undefined>();
  const [groups, setGroups] = useState<readonly WorkspaceGroup[] | undefined>();
  const [sharing, setSharing] = useState<WorkspaceSharing | undefined>();
  const [inviteValue, setInviteValue] = useState("member");
  const [inviteEmail, setInviteEmail] = useState("");
  const [made, setMade] = useState<string | undefined>();
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const dialog = useRef<HTMLDivElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  useModal(dialog);

  const { may } = mine;
  const sees = seesMembers(may);
  const invites = invitesMembers(may);
  const customOn = mine.permissions;
  const server = link.server;
  const token = useCallback(async () => {
    const found = await backend.serverToken(server);
    if (found === undefined) throw new Error(t("syncSignedOut", { server: hostOf(server) }));
    return found;
  }, [server]);

  const load = useCallback(async () => {
    const session = await token();
    const accounts = await backend.servers();
    const meId = accounts.find((account) => account.url === server)?.user.id;
    setMe(meId);
    // A role that sees no one is not refused a list it is not asked for.
    if (!sees) {
      setList([]);
      return;
    }
    const found = await members(backend.serverFetch, server, session, link.workspaceId);
    setList(found);
    setCustom(
      customOn
        ? ((await customRoles(backend.serverFetch, server, session, link.workspaceId)) ?? [])
        : [],
    );
    setWaiting(
      invites ? await invitations(backend.serverFetch, server, session, link.workspaceId) : [],
    );
    setGroups(
      customOn
        ? await workspaceGroups(backend.serverFetch, server, session, link.workspaceId)
        : undefined,
    );
    // Only its owners are told its sharing, and set it.
    const owns = found.some((member) => member.id === meId && member.role === "owner");
    setSharing(
      customOn && owns
        ? await workspaceSharing(backend.serverFetch, server, session, link.workspaceId)
        : undefined,
    );
  }, [token, server, link.workspaceId, sees, invites, customOn]);

  useEffect(() => {
    load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [load]);

  const act = (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    work()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const myRole = list?.find((member) => member.id === me)?.role ?? "guest";
  const known = custom ?? [];
  const inviteChoices = invites ? invitesTo(myRole, may, known) : [];
  const inviting =
    inviteChoices.find((choice) => choice.value === inviteValue)?.value ?? inviteChoices[0]?.value;
  // The domains that hold: as the owners last read them here, else as the server last said.
  const domains = sharing === undefined ? mine.sharingDomains : sharing.holds;

  return (
    <div
      className="switcher-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="switcher dialog members-dialog"
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="members-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <h2 id="members-title">{t("membersTitle", { workspace: link.workspaceName })}</h2>
        {sees ? null : <p>{t("membersSeesNone", { workspace: link.workspaceName })}</p>}
        {list === undefined || !sees ? null : (
          <ul className="member-list" aria-label={t("membersList")}>
            {list.map((member) => {
              const placed = member.groups[0];
              const choices =
                member.id === me ? [] : rolesFor(myRole, may, member.role, placed?.role, known);
              const ownCustom =
                member.customRole === null
                  ? undefined
                  : known.find((role) => role.id === member.customRole?.id);
              const current = choiceOf(ownCustom?.base ?? member.role, ownCustom?.id ?? null);
              const shown = member.customRole?.name ?? roleName(member.role);
              const options = choices.some((choice) => choice.value === current)
                ? choices
                : [{ value: current, label: shown }, ...choices];
              return (
                <li key={member.id}>
                  <span className="member-name">
                    {member.name}
                    {member.id === me ? <span className="hint">{t("membersYou")}</span> : null}
                    {member.deactivated ? (
                      <span className="hint">{t("accountDeactivated")}</span>
                    ) : null}
                    {withinDomains(member.email, domains) ? null : (
                      <span className="hint">{t("sharingOutsideMark")}</span>
                    )}
                    {member.groups.length === 0 ? null : (
                      <span className="hint">
                        {t("membersThroughGroup", {
                          group: member.groups.map(groupLabel).join(", "),
                        })}
                      </span>
                    )}
                  </span>
                  <span className="hint">{member.email}</span>
                  {choices.length === 0 ? (
                    <span className="member-role">{shown}</span>
                  ) : (
                    <select
                      aria-label={t("membersRoleOf", { name: member.name })}
                      value={current}
                      disabled={busy}
                      onChange={(event) => {
                        const label =
                          options.find((choice) => choice.value === event.target.value)?.label ??
                          "";
                        const { role, customRole } = readChoice(event.target.value);
                        act(async () => {
                          await setMemberRole(
                            backend.serverFetch,
                            server,
                            await token(),
                            link.workspaceId,
                            member.id,
                            role,
                            customRole,
                          );
                          await load();
                          setStatus(t("membersRoleChanged", { name: member.name, role: label }));
                        });
                      }}
                    >
                      {options.map((choice) => (
                        <option key={choice.value} value={choice.value}>
                          {choice.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {member.id !== me && placed === undefined && removes(myRole, may, member.role) ? (
                    <button
                      type="button"
                      className="quiet danger"
                      disabled={busy}
                      onClick={() => {
                        act(async () => {
                          await removeMember(
                            backend.serverFetch,
                            server,
                            await token(),
                            link.workspaceId,
                            member.id,
                          );
                          await load();
                          setStatus(t("membersRemoved", { name: member.name }));
                        });
                      }}
                    >
                      {t("membersRemove", { name: member.name })}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {inviting === undefined ? null : (
          <form
            className="member-invite"
            onSubmit={(event) => {
              event.preventDefault();
              const { role, customRole } = readChoice(inviting);
              // Refused here as the server would: while domains hold, an address at them.
              if (domains !== null && !withinDomains(inviteEmail, domains)) {
                setStatus(undefined);
                setError(
                  t(inviteEmail.trim() === "" ? "sharingNameAddress" : "sharingOutside", {
                    domains: domains.join(", "),
                  }),
                );
                return;
              }
              act(async () => {
                const created = await invite(
                  backend.serverFetch,
                  server,
                  await token(),
                  link.workspaceId,
                  role,
                  inviteEmail,
                  customRole,
                );
                setMade(invitationLink(server, created.token));
                setInviteEmail("");
                await load();
              });
            }}
          >
            <fieldset disabled={busy}>
              <legend>{t("membersInvite")}</legend>
              <label className="field">
                {t("membersInviteRole")}
                <select
                  value={inviting}
                  onChange={(event) => {
                    setInviteValue(event.target.value);
                  }}
                >
                  {inviteChoices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                {t("membersInviteEmail")}
                <input
                  type="email"
                  autoComplete="off"
                  value={inviteEmail}
                  aria-describedby="invite-email-hint"
                  onChange={(event) => {
                    setInviteEmail(event.target.value);
                  }}
                />
                <span id="invite-email-hint" className="hint">
                  {domains === null
                    ? t("membersInviteEmailHint")
                    : t("sharingOutside", { domains: domains.join(", ") })}
                </span>
              </label>
              <button type="submit">{t("membersInviteMake")}</button>
            </fieldset>
            {made === undefined ? null : (
              <div className="field">
                <label htmlFor="invite-link">{t("membersInviteLink")}</label>
                <span className="field-actions">
                  <input
                    id="invite-link"
                    ref={linkField}
                    type="text"
                    readOnly
                    value={made}
                    onFocus={(event) => {
                      event.target.select();
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(made).then(
                        () => {
                          setStatus(t("membersInviteCopied"));
                        },
                        () => {
                          linkField.current?.focus();
                          setStatus(t("membersInviteCopyYourself"));
                        },
                      );
                    }}
                  >
                    {t("copy")}
                  </button>
                </span>
                <span className="hint">{t("membersInviteLinkHint")}</span>
              </div>
            )}
          </form>
        )}
        {waiting.length === 0 ? null : (
          <section aria-labelledby="invitations-title">
            <h3 id="invitations-title">{t("membersWaiting")}</h3>
            <ul className="member-list">
              {waiting.map((item) => (
                <li key={item.id}>
                  <span className="member-name">{item.email ?? t("membersAnyone")}</span>
                  <span className="member-role">
                    {item.customRole?.name ?? roleName(item.role)}
                  </span>
                  <span className="hint">
                    {t("membersExpires", { date: expiry.format(Date.parse(item.expiresAt)) })}
                  </span>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      act(async () => {
                        await withdrawInvitation(
                          backend.serverFetch,
                          server,
                          await token(),
                          link.workspaceId,
                          item.id,
                        );
                        await load();
                        setStatus(t("membersWithdrawn"));
                      });
                    }}
                  >
                    {t("membersWithdraw")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups === undefined || list === undefined ? null : (
          <MemberGroups
            link={link}
            groups={groups}
            people={list}
            manages={myRole === "owner" || may.members === "manage"}
            busy={busy}
            token={token}
            act={(work) => {
              act(async () => {
                const said = await work();
                await load();
                setStatus(said);
              });
            }}
          />
        )}
        {customOn && myRole === "owner" && custom !== undefined ? (
          <MemberRoles
            link={link}
            roles={custom}
            busy={busy}
            token={token}
            act={(work) => {
              act(async () => {
                const said = await work();
                await load();
                setStatus(said);
              });
            }}
          />
        ) : null}
        {sharing === undefined ? null : (
          <MemberSharing
            // Read again, the field starts from the domains saved.
            key={sharing.domains.join(",")}
            link={link}
            sharing={sharing}
            busy={busy}
            token={token}
            act={(work) => {
              act(async () => {
                const said = await work();
                await load();
                setStatus(said);
              });
            }}
          />
        )}
        {status === undefined ? null : <p role="status">{status}</p>}
        {error === undefined ? null : <p role="alert">{error}</p>}
        <div className="dialog-actions">
          {leaving ? (
            <span
              className="trash-actions"
              role="group"
              aria-label={t("membersLeaveSure", { workspace: link.workspaceName })}
            >
              <span>{t("membersLeaveSure", { workspace: link.workspaceName })}</span>
              <button
                type="button"
                className="quiet danger"
                disabled={busy}
                onClick={() => {
                  if (me === undefined) return;
                  act(async () => {
                    await removeMember(
                      backend.serverFetch,
                      server,
                      await token(),
                      link.workspaceId,
                      me,
                    );
                    onLeft();
                  });
                }}
              >
                {t("membersLeave")}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setLeaving(false);
                }}
              >
                {t("cancel")}
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="quiet"
              disabled={busy || me === undefined}
              onClick={() => {
                setLeaving(true);
              }}
            >
              {t("membersLeave")}
            </button>
          )}
          <button type="button" className="primary" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
