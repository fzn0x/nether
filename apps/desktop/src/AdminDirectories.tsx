// The console's Directories page (ADR 0085), while the `scim` feature is
// on: the directories that provision the server's accounts, each with the
// email domains it speaks for, and a SCIM directory's address and token or
// an LDAP directory's settings and runs, and a form to add or change one.
// A token is shown once, when it is made; the page shows its last
// characters and when it ends, and warns a month before.
import { type SyntheticEvent, useCallback, useEffect, useState } from "react";
import {
  type LdapPresets,
  type LdapView,
  LdapFields,
  LdapRuns,
  ldapBody,
  ldapForm,
} from "./AdminLdap.tsx";
import { t } from "./messages.ts";
import { choiceOf, readChoice } from "./roles.ts";
import { customRoleLabel, roleName } from "./server.ts";
import { messageOf, webFetch, webServer } from "./web.ts";

interface TokenView {
  readonly hint: string;
  readonly expiresAt: string;
  readonly ended: boolean;
  readonly endsSoon: boolean;
}

interface DirectoryView {
  readonly id: string;
  readonly kind: "scim" | "ldap";
  readonly name: string;
  readonly domains: readonly string[];
  readonly otherDomains: boolean;
  readonly accounts: number;
  readonly deactivated: number;
  readonly scimUrl: string | null;
  readonly token: TokenView | null;
  readonly ldap: LdapView | null;
}

interface DirectoriesState {
  readonly directories: readonly DirectoryView[];
  readonly publicUrl: string | null;
  /** Whether the server can keep an LDAP directory's bind password. */
  readonly secretKey: boolean;
  readonly ldapPresets: LdapPresets;
  readonly signIn: { readonly providers: number; readonly oidc: boolean; readonly codes: boolean };
}

/** A token just made, shown once. */
interface MadeToken {
  readonly id: string;
  readonly token: string;
}

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** How long a new token lasts: a year unless the admin picks another, two at most. */
const lengths = [90, 180, 365, 730] as const;

async function send(path: string, method: string, body?: unknown): Promise<Response> {
  const answer = await webFetch(`${webServer}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!answer.ok) throw new Error(await messageOf(answer));
  return answer;
}

/** Domains as typed: one a line, or separated by commas or spaces. */
function domainList(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((domain) => domain.trim())
    .filter((domain) => domain !== "");
}

function DirectoryForm(props: {
  readonly directory: DirectoryView | undefined;
  readonly busy: boolean;
  readonly presets: LdapPresets;
  readonly secretKey: boolean;
  readonly onSave: (body: Record<string, unknown>) => void;
  readonly onCancel: () => void;
}) {
  const { directory, busy, presets, secretKey, onSave, onCancel } = props;
  const editing = directory !== undefined;
  const [kind, setKind] = useState<"scim" | "ldap">(directory?.kind ?? "scim");
  const [ldap, setLdap] = useState(() => ldapForm(directory?.ldap ?? null, presets));
  const [id, setId] = useState(directory?.id ?? "");
  const [name, setName] = useState(directory?.name ?? "");
  const [domains, setDomains] = useState(directory?.domains.join("\n") ?? "");
  const [otherDomains, setOtherDomains] = useState(directory?.otherDomains ?? false);
  const prefix = editing ? `directory-${directory.id}` : "directory-new";

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onSave({
      ...(editing ? {} : { id: id.trim(), kind }),
      name: name.trim(),
      domains: domainList(domains),
      otherDomains,
      ...(kind === "ldap" ? { ldap: ldapBody(ldap) } : {}),
    });
  };

  return (
    <form className="admin-directory-form" onSubmit={submit}>
      {editing ? null : (
        <fieldset>
          <legend>{t("adminDirectoriesKind")}</legend>
          <label className="field-check">
            <input
              type="radio"
              name="directory-kind"
              checked={kind === "scim"}
              onChange={() => {
                setKind("scim");
              }}
            />
            {t("adminDirectoriesKindScim")}
          </label>
          <label className="field-check">
            <input
              type="radio"
              name="directory-kind"
              checked={kind === "ldap"}
              onChange={() => {
                setKind("ldap");
              }}
            />
            {t("adminDirectoriesKindLdap")}
          </label>
        </fieldset>
      )}
      {kind === "ldap" && !secretKey ? <p role="alert">{t("adminLdapNoSecretKey")}</p> : null}
      {editing ? null : (
        <div className="field">
          <label htmlFor={`${prefix}-id`}>{t("adminDirectoriesId")}</label>
          <input
            id={`${prefix}-id`}
            value={id}
            required
            pattern="[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?"
            aria-describedby={`${prefix}-id-hint`}
            onChange={(event) => {
              setId(event.target.value);
            }}
          />
          <p className="hint" id={`${prefix}-id-hint`}>
            {t("adminDirectoriesIdHint")}
          </p>
        </div>
      )}
      <label className="field">
        {t("adminDirectoriesName")}
        <input
          value={name}
          required
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </label>
      <div className="field">
        <label htmlFor={`${prefix}-domains`}>{t("adminDirectoriesDomains")}</label>
        <textarea
          id={`${prefix}-domains`}
          rows={3}
          value={domains}
          aria-describedby={`${prefix}-domains-hint`}
          onChange={(event) => {
            setDomains(event.target.value);
          }}
        />
        <p className="hint" id={`${prefix}-domains-hint`}>
          {t("adminDirectoriesDomainsHint")}
        </p>
      </div>
      <div className="field">
        <label className="field-check">
          <input
            type="checkbox"
            checked={otherDomains}
            aria-describedby={`${prefix}-other-hint`}
            onChange={(event) => {
              setOtherDomains(event.target.checked);
            }}
          />
          {t("adminDirectoriesOtherDomains")}
        </label>
        <p className="hint" id={`${prefix}-other-hint`}>
          {t("adminDirectoriesOtherDomainsHint")}
        </p>
      </div>
      {kind === "ldap" ? (
        <LdapFields
          prefix={prefix}
          form={ldap}
          editing={editing}
          presets={presets}
          onChange={setLdap}
        />
      ) : null}
      <div className="dialog-actions">
        <button type="button" className="quiet" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {t(editing ? "adminDirectoriesSave" : "adminDirectoriesAdd")}
        </button>
      </div>
    </form>
  );
}

/** What the page says of a directory's token, by its last characters and its end. */
function tokenText(token: TokenView | null): string {
  if (token === null) return t("adminDirectoriesNoToken");
  return t(token.ended ? "adminDirectoriesTokenEnded" : "adminDirectoriesTokenEnds", {
    hint: token.hint,
    date: day.format(new Date(token.expiresAt)),
  });
}

/** A warning a month before the token ends, and a token just made, shown once. */
function TokenNotes(props: {
  readonly directory: DirectoryView;
  readonly made: MadeToken | undefined;
}) {
  const { directory, made } = props;
  const { token } = directory;
  const [copied, setCopied] = useState(false);
  return (
    <>
      {token !== null && !token.ended && token.endsSoon ? (
        <p role="alert">{t("adminDirectoriesTokenSoon")}</p>
      ) : null}
      {made?.id !== directory.id ? null : (
        <div className="field">
          <label htmlFor={`directory-${directory.id}-made`}>{t("adminDirectoriesMadeToken")}</label>
          <span className="field-actions">
            <input
              id={`directory-${directory.id}-made`}
              className="admin-directory-value"
              readOnly
              value={made.token}
              aria-describedby={`directory-${directory.id}-made-hint`}
              onFocus={(event) => {
                event.target.select();
              }}
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(made.token).then(() => {
                  setCopied(true);
                });
              }}
            >
              {t("copy")}
            </button>
          </span>
          <p className="hint" id={`directory-${directory.id}-made-hint`}>
            {copied ? t("adminDirectoriesCopied") : t("adminDirectoriesMadeTokenHint")}
          </p>
        </div>
      )}
    </>
  );
}

interface GroupView {
  readonly id: string;
  readonly name: string;
  readonly externalId: string | null;
  readonly members: number;
  readonly workspaces: readonly {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    /** The custom role it gives there, on `role` as its base (ADR 0089). */
    readonly customRole?: { readonly id: string; readonly name: string } | null;
  }[];
}

interface GroupsState {
  readonly groups: readonly GroupView[];
  readonly workspaces: readonly {
    readonly id: string;
    readonly name: string;
    /** The custom roles a group may give there, while advanced permissions are on. */
    readonly customRoles?: readonly {
      readonly id: string;
      readonly name: string;
      readonly base: string;
    }[];
  }[];
}

const groupRoles = ["member", "admin", "owner"] as const;

/** One group's places, and the form that gives it one more. */
function GroupPlaces(props: {
  readonly directory: DirectoryView;
  readonly group: GroupView;
  readonly workspaces: GroupsState["workspaces"];
  readonly busy: boolean;
  readonly act: (work: () => Promise<string>) => void;
}) {
  const { directory, group, workspaces, busy, act } = props;
  const [workspace, setWorkspace] = useState(workspaces[0]?.id ?? "");
  const [role, setRole] = useState<string>("member");
  const path = (to: string) =>
    `/api/admin/directories/${directory.id}/groups/${group.id}/workspaces/${to}`;
  const prefix = `group-${group.id}`;
  return (
    <li aria-labelledby={`${prefix}-name`}>
      <h4 id={`${prefix}-name`}>
        {group.name}{" "}
        <span className="hint">{t("adminDirectoriesGroupMembers", { count: group.members })}</span>
      </h4>
      {group.workspaces.length === 0 ? (
        <p className="hint">{t("adminDirectoriesGroupNoPlaces")}</p>
      ) : (
        <ul className="admin-directory-places">
          {group.workspaces.map((place) => (
            <li key={place.id}>
              {t("adminDirectoriesGroupPlace", {
                workspace: place.name,
                role: place.customRole?.name ?? roleName(place.role),
              })}{" "}
              <button
                type="button"
                className="quiet"
                disabled={busy}
                aria-label={t("adminDirectoriesGroupUnmapLabel", {
                  group: group.name,
                  workspace: place.name,
                })}
                onClick={() => {
                  act(async () => {
                    await send(path(place.id), "DELETE");
                    return t("adminDirectoriesGroupUnmapped", {
                      group: group.name,
                      workspace: place.name,
                    });
                  });
                }}
              >
                {t("adminDirectoriesGroupUnmap")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {workspaces.length === 0 ? null : (
        <form
          className="admin-directory-map"
          onSubmit={(event) => {
            event.preventDefault();
            const name = workspaces.find((each) => each.id === workspace)?.name ?? "";
            const { role: given, customRole } = readChoice(role);
            act(async () => {
              await send(
                path(workspace),
                "PUT",
                customRole === null ? { role: given } : { role: given, customRole },
              );
              return t("adminDirectoriesGroupMapped", { group: group.name, workspace: name });
            });
          }}
        >
          <label>
            {t("adminDirectoriesGroupWorkspace")}
            <select
              value={workspace}
              onChange={(event) => {
                setWorkspace(event.target.value);
                // Another workspace has other custom roles.
                setRole(readChoice(role).role);
              }}
            >
              {workspaces.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("adminDirectoriesGroupRole")}
            <select
              value={role}
              onChange={(event) => {
                setRole(event.target.value);
              }}
            >
              {groupRoles.map((each) => (
                <option key={each} value={each}>
                  {roleName(each)}
                </option>
              ))}
              {(workspaces.find((each) => each.id === workspace)?.customRoles ?? []).map((each) => (
                <option key={each.id} value={choiceOf(each.base, each.id)}>
                  {customRoleLabel(each)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={busy}
            aria-label={t("adminDirectoriesGroupMapLabel", { group: group.name })}
          >
            {t("adminDirectoriesGroupMap")}
          </button>
        </form>
      )}
    </li>
  );
}

/**
 * A directory's groups, read when opened: the places each gives its
 * members, mapped by an instance admin to workspaces at a role.
 */
function DirectoryGroups(props: { readonly directory: DirectoryView }) {
  const { directory } = props;
  const [state, setState] = useState<GroupsState | undefined>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    const answer = await send(`/api/admin/directories/${directory.id}/groups`, "GET");
    setState((await answer.json()) as GroupsState);
  }, [directory.id]);

  const act = (work: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    work()
      .then(async (done) => {
        await load();
        setStatus(done);
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <details
      className="admin-directory-groups"
      onToggle={(event) => {
        if (event.currentTarget.open && state === undefined) {
          load().catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : String(reason));
          });
        }
      }}
    >
      <summary>{t("adminDirectoriesGroups")}</summary>
      <p className="hint">{t("adminDirectoriesGroupsIntro")}</p>
      {state === undefined ? null : state.groups.length === 0 ? (
        <p>{t(directory.kind === "ldap" ? "adminLdapNoGroups" : "adminDirectoriesNoGroups")}</p>
      ) : (
        <ul className="admin-directory-group-list">
          {state.groups.map((group) => (
            <GroupPlaces
              key={group.id}
              directory={directory}
              group={group}
              workspaces={state.workspaces}
              busy={busy}
              act={act}
            />
          ))}
        </ul>
      )}
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </details>
  );
}

export function DirectoriesPage() {
  const [state, setState] = useState<DirectoriesState | undefined>();
  const [editing, setEditing] = useState<string | undefined>();
  const [removing, setRemoving] = useState<string | undefined>();
  const [made, setMade] = useState<MadeToken | undefined>();
  const [days, setDays] = useState(365);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();

  const load = useCallback(async () => {
    const answer = await send("/api/admin/directories", "GET");
    setState((await answer.json()) as DirectoriesState);
  }, []);

  useEffect(() => {
    load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [load]);

  // While an LDAP directory runs, the page looks again every few seconds.
  const running = state?.directories.some((directory) => directory.ldap?.running === true);
  useEffect(() => {
    if (running !== true) return;
    const timer = setTimeout(() => {
      load().catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    }, 2000);
    return () => {
      clearTimeout(timer);
    };
  }, [running, state, load]);

  const act = (work: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    work()
      .then(async (done) => {
        await load();
        setStatus(done);
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const save = (directory: DirectoryView | undefined, body: Record<string, unknown>) => {
    act(async () => {
      if (directory === undefined) await send("/api/admin/directories", "POST", body);
      else await send(`/api/admin/directories/${directory.id}`, "PATCH", body);
      setEditing(undefined);
      const added = body.kind === "ldap" ? "adminLdapAdded" : "adminDirectoriesAdded";
      return t(directory === undefined ? added : "adminDirectoriesSaved", {
        name: String(body.name),
      });
    });
  };

  const noWayIn = state?.signIn.providers === 0 && !state.signIn.oidc && !state.signIn.codes;

  return (
    <section className="admin-section" aria-labelledby="admin-directories">
      <h2 id="admin-directories">{t("adminDirectories")}</h2>
      <p className="hint">{t("adminDirectoriesIntro")}</p>
      {state === undefined ? null : (
        <>
          {state.publicUrl === null ? <p role="alert">{t("adminDirectoriesNoPublicUrl")}</p> : null}
          {noWayIn ? <p role="alert">{t("adminDirectoriesNoWayIn")}</p> : null}
          {state.directories.length === 0 ? <p>{t("adminDirectoriesNone")}</p> : null}
          <ul className="admin-directories">
            {state.directories.map((directory) => (
              <li key={directory.id} aria-labelledby={`directory-${directory.id}-name`}>
                <h3 id={`directory-${directory.id}-name`}>
                  {directory.name} <span className="hint">{directory.id}</span>
                </h3>
                {editing === directory.id ? (
                  <DirectoryForm
                    directory={directory}
                    busy={busy}
                    presets={state.ldapPresets}
                    secretKey={state.secretKey}
                    onSave={(body) => {
                      save(directory, body);
                    }}
                    onCancel={() => {
                      setEditing(undefined);
                    }}
                  />
                ) : (
                  <>
                    <dl className="admin-usage">
                      <div>
                        <dt>{t("adminDirectoriesDomains")}</dt>
                        <dd>
                          {directory.domains.length === 0
                            ? t("adminDirectoriesNoDomains")
                            : directory.domains.join(", ")}
                          {directory.otherDomains ? (
                            <span className="hint"> {t("adminDirectoriesAndOthers")}</span>
                          ) : null}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("adminDirectoriesAccounts")}</dt>
                        <dd>
                          {t("adminDirectoriesAccountsCount", {
                            count: directory.accounts,
                            deactivated: directory.deactivated,
                          })}
                        </dd>
                      </div>
                      {directory.ldap === null ? (
                        <>
                          <div>
                            <dt>{t("adminDirectoriesAddress")}</dt>
                            <dd className="admin-directory-value">
                              {directory.scimUrl ?? t("adminDirectoriesNoAddress")}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("adminDirectoriesToken")}</dt>
                            <dd>{tokenText(directory.token)}</dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <dt>{t("adminLdapUrl")}</dt>
                            <dd className="admin-directory-value">{directory.ldap.url}</dd>
                          </div>
                          <div>
                            <dt>{t("adminLdapBindDn")}</dt>
                            <dd className="admin-directory-value">{directory.ldap.bindDn}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                    {directory.ldap === null ? (
                      <TokenNotes directory={directory} made={made} />
                    ) : (
                      <LdapRuns
                        id={directory.id}
                        name={directory.name}
                        ldap={directory.ldap}
                        onChanged={load}
                      />
                    )}
                    <DirectoryGroups directory={directory} />
                    <div className="dialog-actions">
                      {removing === directory.id ? (
                        <>
                          <span>{t("adminDirectoriesRemoveAsk", { name: directory.name })}</span>
                          <button
                            type="button"
                            className="quiet"
                            onClick={() => {
                              setRemoving(undefined);
                            }}
                          >
                            {t("adminDirectoriesKeep")}
                          </button>
                          <button
                            type="button"
                            className="quiet danger"
                            disabled={busy}
                            onClick={() => {
                              act(async () => {
                                await send(`/api/admin/directories/${directory.id}`, "DELETE");
                                setRemoving(undefined);
                                return t("adminDirectoriesRemoved", { name: directory.name });
                              });
                            }}
                          >
                            {t("adminDirectoriesRemove")}
                          </button>
                        </>
                      ) : (
                        <>
                          {directory.kind !== "scim" ? null : (
                            <>
                              <label className="admin-directory-lasts">
                                {t("adminDirectoriesLasts")}
                                <select
                                  value={days}
                                  onChange={(event) => {
                                    setDays(Number(event.target.value));
                                  }}
                                >
                                  {lengths.map((length) => (
                                    <option key={length} value={length}>
                                      {t("adminDirectoriesDays", { days: length })}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  act(async () => {
                                    const answer = await send(
                                      `/api/admin/directories/${directory.id}/token`,
                                      "POST",
                                      { days },
                                    );
                                    const { token } = (await answer.json()) as {
                                      readonly token: string;
                                    };
                                    setMade({ id: directory.id, token });
                                    return t("adminDirectoriesTokenMade", { name: directory.name });
                                  });
                                }}
                              >
                                {t(
                                  directory.token === null
                                    ? "adminDirectoriesMakeToken"
                                    : "adminDirectoriesNewToken",
                                )}
                              </button>
                              {directory.token === null ? null : (
                                <button
                                  type="button"
                                  className="quiet"
                                  disabled={busy}
                                  onClick={() => {
                                    act(async () => {
                                      await send(
                                        `/api/admin/directories/${directory.id}/token`,
                                        "DELETE",
                                      );
                                      setMade(undefined);
                                      return t("adminDirectoriesTokenRevoked", {
                                        name: directory.name,
                                      });
                                    });
                                  }}
                                >
                                  {t("adminDirectoriesRevoke")}
                                </button>
                              )}
                            </>
                          )}
                          <button
                            type="button"
                            className="quiet"
                            onClick={() => {
                              setRemoving(directory.id);
                            }}
                          >
                            {t("adminDirectoriesRemove")}
                          </button>
                          <button
                            type="button"
                            className="quiet"
                            onClick={() => {
                              setEditing(directory.id);
                            }}
                          >
                            {t("adminDirectoriesChange")}
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
          {editing === "" ? (
            <DirectoryForm
              directory={undefined}
              busy={busy}
              presets={state.ldapPresets}
              secretKey={state.secretKey}
              onSave={(body) => {
                save(undefined, body);
              }}
              onCancel={() => {
                setEditing(undefined);
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditing("");
              }}
            >
              {t("adminDirectoriesAddDirectory")}
            </button>
          )}
        </>
      )}
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </section>
  );
}
