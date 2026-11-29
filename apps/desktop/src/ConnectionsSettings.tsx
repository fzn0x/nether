// The Connections tab of the vault's settings (ADR 0090): the person's
// accounts at other services, which Nether's integrations reach for them,
// kept on this device with their secrets in the system's keychain. Every
// vault on the device shares them; each turns the integrations on for
// itself. A plugin never sees this form, nor a secret. This part adds ICS
// feeds and CalDAV accounts; the other services come with their
// integrations.
import {
  type AddressProblem,
  type CheckProblem,
  type ConnectionSecret,
  type KeptConnection,
  caldavConnection,
  feedConnection,
  readAddress,
} from "@nether/integrations";
import type { Service } from "@nether/plugin-api";
import { type SyntheticEvent, useCallback, useEffect, useId, useState } from "react";
import type { ConnectionsHub } from "./connections.ts";
import { type MessageKey, t } from "./messages.ts";

const addressProblems: Readonly<Record<AddressProblem, MessageKey>> = {
  empty: "connectionAddressEmpty",
  scheme: "connectionAddressScheme",
  host: "connectionAddressHost",
  credentials: "connectionAddressCredentials",
};

/** A CalDAV server's address, read: no webcal: there, and its words of its own. */
const accountProblems: Readonly<Record<AddressProblem, MessageKey>> = {
  empty: "caldavAddressEmpty",
  scheme: "caldavAddressScheme",
  host: "caldavAddressHost",
  credentials: "caldavAddressCredentials",
};

/** The services the tab adds connections to, each with a form of its own. */
export type FormService = Extract<Service, "ics" | "caldav">;

/** Whether the tab has a form for a service. */
export function hasForm(service: Service | undefined): service is FormService {
  return service === "ics" || service === "caldav";
}

/** Why a connection did not check, in the app's words, a feed's or a server's. */
export function checkText(problem: CheckProblem, service: FormService = "ics"): string {
  const server = service === "caldav";
  switch (problem.problem) {
    case "status":
      return t(server ? "caldavCheckStatus" : "connectionCheckStatus", {
        status: String(problem.status),
      });
    case "notCalendar":
      return t("connectionCheckNotCalendar");
    case "unauthorized":
      return t("connectionCheckUnauthorized");
    case "unreachable":
      return t(server ? "caldavCheckUnreachable" : "connectionCheckUnreachable", {
        reason: problem.message,
      });
  }
}

/** Checks a connection, keeps it when it works, and says how that goes. */
function useCheckAndAdd(hub: ConnectionsHub, onAdded: (connection: KeptConnection) => void) {
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const run = (
    service: FormService,
    { connection, secret }: { connection: KeptConnection; secret: ConnectionSecret },
  ) => {
    setBusy(true);
    setError(undefined);
    setStatus(t(service === "caldav" ? "caldavChecking" : "connectionChecking"));
    void (async () => {
      try {
        const problem = await hub.check(connection, secret);
        if (problem !== undefined) {
          setStatus(undefined);
          setError(checkText(problem, service));
          return;
        }
        const kept = await hub.add(connection, secret);
        setStatus(undefined);
        onAdded(kept);
      } catch (reason) {
        setStatus(undefined);
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        setBusy(false);
      }
    })();
  };
  return { status, error, busy, setError, run };
}

interface FeedDraft {
  readonly name: string;
  readonly address: string;
  readonly password: boolean;
  readonly user: string;
  readonly secret: string;
}

const blank: FeedDraft = { name: "", address: "", password: false, user: "", secret: "" };

function FeedForm(props: {
  readonly hub: ConnectionsHub;
  readonly onAdded: (connection: KeptConnection) => void;
  readonly onCancel: () => void;
}) {
  const { hub, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<FeedDraft>(blank);
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, onAdded);
  const change = (next: Partial<FeedDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const read = readAddress(draft.address, hub.http);
    if (read.url === undefined) {
      setError(t(addressProblems[read.problem]));
      return;
    }
    run(
      "ics",
      feedConnection({
        id: "",
        name: draft.name,
        url: read.url,
        ...(draft.password ? { user: draft.user, password: draft.secret } : {}),
      }),
    );
  };

  return (
    <form className="ai-provider-form" onSubmit={submit}>
      <fieldset>
        <legend>{t("connectionAddFeed")}</legend>
        <div className="field">
          <label htmlFor={field("address")}>{t("connectionFeedAddress")}</label>
          <input
            id={field("address")}
            value={draft.address}
            spellCheck={false}
            inputMode="url"
            autoComplete="off"
            aria-describedby={field("address-hint")}
            onChange={(event) => {
              change({ address: event.target.value });
            }}
          />
          <span className="hint" id={field("address-hint")}>
            {t("connectionFeedAddressHint")}
          </span>
        </div>
        <div className="field">
          <label htmlFor={field("name")}>{t("connectionName")}</label>
          <input
            id={field("name")}
            value={draft.name}
            aria-describedby={field("name-hint")}
            onChange={(event) => {
              change({ name: event.target.value });
            }}
          />
          <span className="hint" id={field("name-hint")}>
            {t("connectionNameHint")}
          </span>
        </div>
        <label className="field-check">
          <input
            type="checkbox"
            checked={draft.password}
            onChange={(event) => {
              change({ password: event.target.checked });
            }}
          />
          {t("connectionFeedPassword")}
        </label>
        {draft.password ? (
          <>
            <label className="field">
              {t("connectionUser")}
              <input
                value={draft.user}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  change({ user: event.target.value });
                }}
              />
            </label>
            <label className="field">
              {t("connectionPassword")}
              <input
                type="password"
                value={draft.secret}
                autoComplete="off"
                onChange={(event) => {
                  change({ secret: event.target.value });
                }}
              />
            </label>
          </>
        ) : null}
        {status === undefined ? null : <p role="status">{status}</p>}
        {error === undefined ? null : <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {t("connectionCheckAndAdd")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

interface AccountDraft {
  readonly name: string;
  readonly address: string;
  readonly user: string;
  readonly secret: string;
}

/** A CalDAV account: the server's address, a user name and an app password. */
function AccountForm(props: {
  readonly hub: ConnectionsHub;
  readonly onAdded: (connection: KeptConnection) => void;
  readonly onCancel: () => void;
}) {
  const { hub, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<AccountDraft>({
    name: "",
    address: "",
    user: "",
    secret: "",
  });
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, onAdded);
  const change = (next: Partial<AccountDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const read = readAddress(draft.address, hub.http);
    if (read.url === undefined) {
      setError(t(accountProblems[read.problem]));
      return;
    }
    if (draft.user.trim() === "" || draft.secret === "") {
      setError(t("caldavCredentialsEmpty"));
      return;
    }
    run(
      "caldav",
      caldavConnection({
        id: "",
        name: draft.name,
        url: read.url,
        user: draft.user,
        password: draft.secret,
      }),
    );
  };

  return (
    <form className="ai-provider-form" onSubmit={submit}>
      <fieldset>
        <legend>{t("caldavAdd")}</legend>
        <div className="field">
          <label htmlFor={field("address")}>{t("caldavAddress")}</label>
          <input
            id={field("address")}
            value={draft.address}
            spellCheck={false}
            inputMode="url"
            autoComplete="off"
            aria-describedby={field("address-hint")}
            onChange={(event) => {
              change({ address: event.target.value });
            }}
          />
          <span className="hint" id={field("address-hint")}>
            {t("caldavAddressHint")}
          </span>
        </div>
        <div className="field">
          <label htmlFor={field("name")}>{t("connectionName")}</label>
          <input
            id={field("name")}
            value={draft.name}
            aria-describedby={field("name-hint")}
            onChange={(event) => {
              change({ name: event.target.value });
            }}
          />
          <span className="hint" id={field("name-hint")}>
            {t("caldavNameHint")}
          </span>
        </div>
        <div className="field">
          <label htmlFor={field("user")}>{t("connectionUser")}</label>
          <input
            id={field("user")}
            value={draft.user}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              change({ user: event.target.value });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={field("password")}>{t("caldavPassword")}</label>
          <input
            id={field("password")}
            type="password"
            value={draft.secret}
            autoComplete="off"
            aria-describedby={field("password-hint")}
            onChange={(event) => {
              change({ secret: event.target.value });
            }}
          />
          <span className="hint" id={field("password-hint")}>
            {t("caldavPasswordHint")}
          </span>
        </div>
        {status === undefined ? null : <p role="status">{status}</p>}
        {error === undefined ? null : <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {t("connectionCheckAndAdd")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** What a connection is, in a line: its service, where it is, and who it acts as. */
export function connectionLine(connection: KeptConnection): string {
  const parts: string[] = [];
  if (connection.service === "caldav") {
    parts.push(t("caldavAt", { address: connection.address }));
    const others = connection.origins.slice(1).map((origin) => new URL(origin).host);
    if (others.length > 0) {
      parts.push(
        t("caldavAlsoReaches", {
          hosts: new Intl.ListFormat("en", { type: "conjunction" }).format(others),
        }),
      );
    }
  } else {
    parts.push(t("connectionIcsAt", { host: connection.address }));
  }
  if (connection.account !== "") parts.push(t("connectionAs", { account: connection.account }));
  return parts.join(" ");
}

function Renaming(props: {
  readonly connection: KeptConnection;
  readonly onSave: (name: string) => void;
  readonly onCancel: () => void;
}) {
  const { connection, onSave, onCancel } = props;
  const [name, setName] = useState(connection.name);
  return (
    <form
      className="connection-rename"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() !== "") onSave(name.trim());
      }}
    >
      <label className="field">
        {t("connectionRenameLabel", { name: connection.name })}
        <input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </label>
      <div className="ai-provider-actions">
        <button type="button" className="quiet" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="primary">
          {t("save")}
        </button>
      </div>
    </form>
  );
}

export function ConnectionsSettings(props: {
  readonly hub: ConnectionsHub;
  /** The service a plugin asked to add a connection to, whose form opens. */
  readonly adding: Service | undefined;
  readonly onClose: () => void;
}) {
  const { hub, onClose } = props;
  const [connections, setConnections] = useState<readonly KeptConnection[] | undefined>();
  const [adding, setAdding] = useState<FormService | undefined>(
    hasForm(props.adding) ? props.adding : undefined,
  );
  const [renaming, setRenaming] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(() => {
    hub.list().then(setConnections, (reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [hub]);
  useEffect(() => {
    load();
    return hub.subscribe(load);
  }, [hub, load]);

  const act = (work: () => Promise<void>, done: string) => {
    setError(undefined);
    work().then(
      () => {
        setStatus(done);
      },
      (reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      },
    );
  };

  /** What either form is given: where it adds, and what closing it does. */
  const form = {
    hub,
    onCancel: () => {
      setAdding(undefined);
    },
    onAdded: (connection: KeptConnection) => {
      setAdding(undefined);
      setStatus(t("connectionAdded", { name: connection.name }));
    },
  };

  return (
    <div className="settings-form ai-settings">
      <h3>{t("connectionsTab")}</h3>
      <div className="dialog-body">
        <p className="hint">{t("connectionsIntro")}</p>
        <h4>{t("connectionsOnDevice")}</h4>
        {connections === undefined ? null : connections.length === 0 ? (
          <p className="hint">{t("connectionsNone")}</p>
        ) : (
          <ul className="plugin-list ai-providers">
            {connections.map((connection) => {
              const nameId = `connection-name-${connection.id}`;
              return (
                <li key={connection.id}>
                  <div className="ai-provider-head">
                    <strong id={nameId}>{connection.name}</strong>
                  </div>
                  <p className="hint">{connectionLine(connection)}</p>
                  {renaming === connection.id ? (
                    <Renaming
                      connection={connection}
                      onCancel={() => {
                        setRenaming(undefined);
                      }}
                      onSave={(name) => {
                        setRenaming(undefined);
                        act(() => hub.rename(connection, name), t("connectionRenamed", { name }));
                      }}
                    />
                  ) : (
                    <div className="ai-provider-actions">
                      <button
                        type="button"
                        className="quiet"
                        id={`connection-rename-${connection.id}`}
                        aria-labelledby={`connection-rename-${connection.id} ${nameId}`}
                        onClick={() => {
                          setRenaming(connection.id);
                        }}
                      >
                        {t("renameDo")}
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        id={`connection-remove-${connection.id}`}
                        aria-labelledby={`connection-remove-${connection.id} ${nameId}`}
                        onClick={() => {
                          act(
                            () => hub.remove(connection.id),
                            t("connectionRemoved", { name: connection.name }),
                          );
                        }}
                      >
                        {t("connectionRemove")}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {adding === undefined ? (
          <div className="ai-provider-actions">
            <button
              type="button"
              onClick={() => {
                setStatus(undefined);
                setAdding("ics");
              }}
            >
              {t("connectionAddFeed")}
            </button>
            <button
              type="button"
              onClick={() => {
                setStatus(undefined);
                setAdding("caldav");
              }}
            >
              {t("caldavAdd")}
            </button>
          </div>
        ) : adding === "caldav" ? (
          <AccountForm {...form} />
        ) : (
          <FeedForm {...form} />
        )}
        {status === undefined ? null : <p role="status">{status}</p>}
        {error === undefined ? null : <p role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          {t("close")}
        </button>
      </div>
    </div>
  );
}
