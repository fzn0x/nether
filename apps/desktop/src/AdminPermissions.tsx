// The admin console's Permissions page (ADR 0089): a directory's groups
// offered to workspaces for access alone. An offered group places no one
// there; the workspace may grant it teamspaces and pages, which reach its
// members who are in the workspace by other means. Taking the offer back
// takes those grants, unless the group is placed there too.
import { type SyntheticEvent, useCallback, useEffect, useState } from "react";
import { t } from "./messages.ts";
import { messageOf, webFetch, webServer } from "./web.ts";

interface Named {
  readonly id: string;
  readonly name: string;
}

interface OfferedGroup extends Named {
  readonly directory: Named;
}

interface OffersState {
  readonly offers: readonly { readonly group: OfferedGroup; readonly workspace: Named }[];
  readonly groups: readonly OfferedGroup[];
  readonly workspaces: readonly Named[];
}

async function send(path: string, method = "GET"): Promise<Response> {
  const answer = await webFetch(`${webServer}${path}`, { method });
  if (!answer.ok) throw new Error(await messageOf(answer));
  return answer;
}

export function PermissionsPage() {
  const [state, setState] = useState<OffersState | undefined>();
  const [group, setGroup] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();

  const load = useCallback(async () => {
    setState((await (await send("/api/admin/group-offers")).json()) as OffersState);
  }, []);

  useEffect(() => {
    load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [load]);

  const act = (work: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    work()
      .then(async (said) => {
        await load();
        setStatus(said);
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const chosenGroup = state?.groups.find((each) => each.id === group) ?? state?.groups[0];
  const chosenWorkspace =
    state?.workspaces.find((each) => each.id === workspace) ?? state?.workspaces[0];

  const offer = (event: SyntheticEvent) => {
    event.preventDefault();
    if (chosenGroup === undefined || chosenWorkspace === undefined) return;
    act(async () => {
      await send(`/api/admin/group-offers/${chosenGroup.id}/${chosenWorkspace.id}`, "PUT");
      return t("adminOfferMade", { group: chosenGroup.name, workspace: chosenWorkspace.name });
    });
  };

  return (
    <section className="admin-section" aria-labelledby="admin-permissions">
      <h2 id="admin-permissions">{t("adminPermissions")}</h2>
      <h3 id="admin-offers">{t("adminOffers")}</h3>
      <p className="hint">{t("adminOffersIntro")}</p>
      {state === undefined ? (
        error === undefined ? (
          <p role="status">{t("adminOpening")}</p>
        ) : null
      ) : (
        <>
          {state.offers.length === 0 ? (
            <p>{t("adminOffersNone")}</p>
          ) : (
            <ul aria-labelledby="admin-offers">
              {state.offers.map(({ group: offered, workspace: to }) => (
                <li key={`${offered.id} ${to.id}`}>
                  {t("adminOfferLine", {
                    group: offered.name,
                    directory: offered.directory.name,
                    workspace: to.name,
                  })}{" "}
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    aria-label={t("adminOfferWithdrawLabel", {
                      group: offered.name,
                      workspace: to.name,
                    })}
                    onClick={() => {
                      act(async () => {
                        await send(`/api/admin/group-offers/${offered.id}/${to.id}`, "DELETE");
                        return t("adminOfferWithdrawn", {
                          group: offered.name,
                          workspace: to.name,
                        });
                      });
                    }}
                  >
                    {t("adminOfferWithdraw")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {state.groups.length === 0 || state.workspaces.length === 0 ? (
            <p className="hint">{t("adminOffersNoGroups")}</p>
          ) : (
            <form className="admin-directory-map" onSubmit={offer}>
              <label>
                {t("adminOfferGroup")}
                <select
                  value={chosenGroup?.id ?? ""}
                  onChange={(event) => {
                    setGroup(event.target.value);
                  }}
                >
                  {state.groups.map((each) => (
                    <option key={each.id} value={each.id}>
                      {t("adminOfferGroupOption", {
                        group: each.name,
                        directory: each.directory.name,
                      })}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("adminDirectoriesGroupWorkspace")}
                <select
                  value={chosenWorkspace?.id ?? ""}
                  onChange={(event) => {
                    setWorkspace(event.target.value);
                  }}
                >
                  {state.workspaces.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy}>
                {t("adminOfferMake")}
              </button>
            </form>
          )}
        </>
      )}
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </section>
  );
}
