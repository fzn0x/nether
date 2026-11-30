// The console's sharing domains, with advanced permissions on (ADR 0089): the
// domains every workspace shares within, and workspaces set apart with
// domains of their own, or with none, to share with anyone. An instance
// admin's domains hold over a workspace's owners'. Published sites stay
// public: the domains do not touch them.
import { type SyntheticEvent, useCallback, useEffect, useState } from "react";
import { t } from "./messages.ts";
import { typedDomains } from "./sharingDomains.ts";
import { messageOf, webFetch, webServer } from "./web.ts";

interface Named {
  readonly id: string;
  readonly name: string;
}

interface SharingState {
  /** The domains every workspace shares within; none leaves them to each workspace's owners. */
  readonly every: readonly string[];
  /** Workspaces set apart, each with its domains; none means anyone. */
  readonly apart: readonly { readonly workspace: Named; readonly domains: readonly string[] }[];
  /** The server's own domains, its single sign-on providers' and directories'. */
  readonly offered: readonly string[];
  /** The workspaces to set apart. */
  readonly workspaces: readonly Named[];
}

async function send(path: string, method = "GET", body?: unknown): Promise<Response> {
  const answer = await webFetch(`${webServer}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!answer.ok) throw new Error(await messageOf(answer));
  return answer;
}

export function SharingDomainsPage() {
  const [state, setState] = useState<SharingState | undefined>();
  const [every, setEvery] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [apart, setApart] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();

  const load = useCallback(async () => {
    const found = (await (await send("/api/admin/sharing")).json()) as SharingState;
    setState(found);
    setEvery(found.every.join(", "));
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

  const saveEvery = (event: SyntheticEvent) => {
    event.preventDefault();
    const domains = typedDomains(every);
    act(async () => {
      await send("/api/admin/sharing", "PUT", { domains });
      return domains.length === 0
        ? t("adminSharingEveryCleared")
        : t("adminSharingEverySaved", { domains: domains.join(", ") });
    });
  };

  const workspaces = state?.workspaces ?? [];
  const chosen = workspaces.find((each) => each.id === workspace) ?? workspaces[0];
  const setApartNow = (event: SyntheticEvent) => {
    event.preventDefault();
    if (chosen === undefined) return;
    const domains = typedDomains(apart);
    act(async () => {
      await send(`/api/admin/sharing/workspaces/${chosen.id}`, "PUT", { domains });
      setApart("");
      return domains.length === 0
        ? t("adminSharingApartAnyoneDone", { workspace: chosen.name })
        : t("adminSharingApartDone", { workspace: chosen.name, domains: domains.join(", ") });
    });
  };

  const offered =
    state === undefined || state.offered.length === 0
      ? ""
      : ` ${t("adminSharingOffered", { domains: state.offered.join(", ") })}`;
  return (
    <section className="admin-section" aria-labelledby="admin-sharing">
      <h2 id="admin-sharing">{t("adminSharing")}</h2>
      <p className="hint">{t("adminSharingIntro")}</p>
      {state === undefined ? (
        error === undefined ? (
          <p role="status">{t("adminOpening")}</p>
        ) : null
      ) : (
        <>
          <form className="admin-directory-map" onSubmit={saveEvery}>
            <label>
              {t("adminSharingEvery")}
              <input
                type="text"
                value={every}
                autoComplete="off"
                aria-describedby="admin-sharing-every-hint"
                onChange={(event) => {
                  setEvery(event.target.value);
                }}
              />
            </label>
            <button type="submit" disabled={busy}>
              {t("adminSharingEverySave")}
            </button>
          </form>
          <p id="admin-sharing-every-hint" className="hint">
            {t("adminSharingEveryHint")}
            {offered}
          </p>
          <h3 id="admin-sharing-apart">{t("adminSharingApart")}</h3>
          {state.apart.length === 0 ? (
            <p>{t("adminSharingApartNone")}</p>
          ) : (
            <ul aria-labelledby="admin-sharing-apart">
              {state.apart.map(({ workspace: set, domains }) => (
                <li key={set.id}>
                  {domains.length === 0
                    ? t("adminSharingApartAnyone", { workspace: set.name })
                    : t("adminSharingApartLine", {
                        workspace: set.name,
                        domains: domains.join(", "),
                      })}{" "}
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    aria-label={t("adminSharingPutBackLabel", { workspace: set.name })}
                    onClick={() => {
                      act(async () => {
                        await send(`/api/admin/sharing/workspaces/${set.id}`, "DELETE");
                        return t("adminSharingPutBackDone", { workspace: set.name });
                      });
                    }}
                  >
                    {t("adminSharingPutBack")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chosen === undefined ? null : (
            <>
              <form className="admin-directory-map" onSubmit={setApartNow}>
                <label>
                  {t("adminDirectoriesGroupWorkspace")}
                  <select
                    value={chosen.id}
                    onChange={(event) => {
                      setWorkspace(event.target.value);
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
                  {t("adminSharingApartDomains")}
                  <input
                    type="text"
                    value={apart}
                    autoComplete="off"
                    aria-describedby="admin-sharing-apart-hint"
                    onChange={(event) => {
                      setApart(event.target.value);
                    }}
                  />
                </label>
                <button type="submit" disabled={busy}>
                  {t("adminSharingApartSet")}
                </button>
              </form>
              <p id="admin-sharing-apart-hint" className="hint">
                {t("adminSharingApartHint")}
              </p>
            </>
          )}
        </>
      )}
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </section>
  );
}
