// The Connections tab of the vault's settings (ADR 0090): the person's
// accounts at other services, which Nether's integrations reach for them.
// On the desktop, those kept on this device, their secrets in the system's
// keychain, shared by every vault here; and, for a vault of a workspace,
// those kept on the account's server, their secrets sealed there, as the
// web app has them alone. Each vault turns the integrations on for itself.
// A plugin never sees this form, nor a secret. ICS feeds, CalDAV accounts,
// GitHub and Slack tokens, and Google by the person's own client, on the
// device; and GitHub, Google and Slack through the admin's app on the
// server.
import {
  type AddressProblem,
  type CheckProblem,
  type ConnectionSecret,
  type GoogleService,
  type KeptConnection,
  caldavConnection,
  feedConnection,
  githubConnection,
  googleConnection,
  isGoogle,
  readAddress,
  slackConnection,
} from "@nether/integrations";
import type { Service } from "@nether/plugin-api";
import { type SyntheticEvent, useCallback, useEffect, useId, useState } from "react";
import type { ConnectionsHub, ListedConnection, Where } from "./connections.ts";
import { backend } from "./backend.ts";
import { connectOwnClient } from "./googleClient.ts";
import { type MessageKey, t } from "./messages.ts";
import { CheckFailed, type ConnectionInput, type ServerState } from "./serverConnections.ts";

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
export type FormService = Extract<
  Service,
  "ics" | "caldav" | "github" | "google-calendar" | "google-drive" | "slack"
>;

/** Whether the tab has a form for a service. */
export function hasForm(service: Service | undefined): service is FormService {
  return (
    service === "ics" ||
    service === "caldav" ||
    service === "github" ||
    service === "google-calendar" ||
    service === "google-drive" ||
    service === "slack"
  );
}

/** Whether a service's form adds to this device alone: a token, or the person's own Google client. */
export function deviceOnly(service: FormService): boolean {
  return service === "github" || service === "slack" || isGoogle(service);
}

/** A Google service's name, as Google Calendar. */
function googleName(service: GoogleService): string {
  return t(service === "google-calendar" ? "googleCalendar" : "googleDrive");
}

/** Why a connection did not check, in the app's words, a feed's or a server's. */
export function checkText(problem: CheckProblem, service: FormService = "ics"): string {
  const server = service === "caldav";
  if (service === "slack") {
    return problem.problem === "unauthorized"
      ? t("slackCheckRefused")
      : problem.problem === "unreachable"
        ? t("slackCheckUnreachable", { reason: problem.message })
        : t("slackCheckStatus", {
            status: problem.problem === "status" ? String(problem.status) : "",
          });
  }
  if (isGoogle(service) && (problem.problem === "status" || problem.problem === "unauthorized")) {
    return problem.problem === "status"
      ? t("googleCheckStatus", { status: String(problem.status) })
      : t("googleCheckRefused");
  }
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

/** Where a form adds a connection, and whether an address there may be `http:`. */
interface Target {
  readonly where: Where;
  readonly http: boolean;
}

/** What a form makes: a connection with its secret for the device, and what it sends the server. */
interface Made {
  readonly connection: KeptConnection;
  readonly secret: ConnectionSecret;
  /** What the server checks and keeps; none for what only the device keeps, as a GitHub token. */
  readonly input?: ConnectionInput;
  /** The connection once the check named whom it acts as, as GitHub's login, and where, as a Slack workspace. */
  readonly withAccount?: (account: string, web: string | undefined) => KeptConnection;
}

/**
 * Checks a connection and keeps it when it works, and says how that goes:
 * on the device, checked here; on the server, which checks it at the
 * service before it keeps it.
 */
function useCheckAndAdd(
  hub: ConnectionsHub,
  target: Target,
  onAdded: (connection: KeptConnection) => void,
) {
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const run = (service: FormService, { connection, secret, input, withAccount }: Made) => {
    setBusy(true);
    setError(undefined);
    setStatus(
      t(
        service === "caldav"
          ? "caldavChecking"
          : service === "github"
            ? "githubChecking"
            : isGoogle(service)
              ? "googleChecking"
              : service === "slack"
                ? "slackChecking"
                : "connectionChecking",
      ),
    );
    void (async () => {
      try {
        if (target.where === "server" && input !== undefined) {
          const kept = await hub.addOnServer(input);
          setStatus(undefined);
          onAdded(kept);
          return;
        }
        const checked = await hub.identify(connection, secret);
        if (checked.problem !== undefined) {
          setStatus(undefined);
          setError(checkText(checked.problem, service));
          return;
        }
        const named =
          checked.account === undefined || withAccount === undefined
            ? connection
            : withAccount(checked.account, checked.web);
        const kept = await hub.add(named, secret);
        setStatus(undefined);
        onAdded(kept);
      } catch (reason) {
        setStatus(undefined);
        setError(
          reason instanceof CheckFailed
            ? checkText(reason.problem, service)
            : reason instanceof Error
              ? reason.message
              : String(reason),
        );
      } finally {
        setBusy(false);
      }
    })();
  };
  return { status, error, busy, setError, setStatus, setBusy, run };
}

interface FeedDraft {
  readonly name: string;
  readonly address: string;
  readonly password: boolean;
  readonly user: string;
  readonly secret: string;
}

const blank: FeedDraft = { name: "", address: "", password: false, user: "", secret: "" };

/** What either form is given: the hub, where it adds, and what adding or closing it does. */
interface FormProps {
  readonly hub: ConnectionsHub;
  readonly target: Target;
  readonly onAdded: (connection: KeptConnection) => void;
  readonly onCancel: () => void;
  /** The service the form opens for, where it adds to more than one. */
  readonly service?: FormService;
}

function FeedForm(props: FormProps) {
  const { hub, target, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<FeedDraft>(blank);
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, target, onAdded);
  const change = (next: Partial<FeedDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const read = readAddress(draft.address, target.http);
    if (read.url === undefined) {
      setError(t(addressProblems[read.problem]));
      return;
    }
    const credentials = draft.password ? { user: draft.user, password: draft.secret } : {};
    run("ics", {
      ...feedConnection({ id: "", name: draft.name, url: read.url, ...credentials }),
      input: { service: "ics", name: draft.name, address: read.url.href, ...credentials },
    });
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
function AccountForm(props: FormProps) {
  const { hub, target, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<AccountDraft>({
    name: "",
    address: "",
    user: "",
    secret: "",
  });
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, target, onAdded);
  const change = (next: Partial<AccountDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const read = readAddress(draft.address, target.http);
    if (read.url === undefined) {
      setError(t(accountProblems[read.problem]));
      return;
    }
    if (draft.user.trim() === "" || draft.secret === "") {
      setError(t("caldavCredentialsEmpty"));
      return;
    }
    const credentials = { user: draft.user, password: draft.secret };
    run("caldav", {
      ...caldavConnection({ id: "", name: draft.name, url: read.url, ...credentials }),
      input: { service: "caldav", name: draft.name, address: read.url.href, ...credentials },
    });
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

interface TokenDraft {
  readonly name: string;
  readonly token: string;
  readonly enterprise: boolean;
  readonly server: string;
}

/** A GitHub token, on the device with no server: fine-grained, Issues, Pull requests and Metadata read only. */
function TokenForm(props: FormProps) {
  const { hub, target, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<TokenDraft>({
    name: "",
    token: "",
    enterprise: false,
    server: "",
  });
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, target, onAdded);
  const change = (next: Partial<TokenDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (draft.token.trim() === "") {
      setError(t("githubTokenEmpty"));
      return;
    }
    let server: URL | undefined;
    if (draft.enterprise) {
      const read = readAddress(draft.server, false);
      if (read.url === undefined) {
        setError(t("githubServerAddress"));
        return;
      }
      server = read.url;
    }
    const given = {
      id: "",
      name: draft.name,
      token: draft.token,
      ...(server === undefined ? {} : { server }),
    };
    run("github", {
      ...githubConnection(given),
      withAccount: (account) => githubConnection({ ...given, account }).connection,
    });
  };

  return (
    <form className="ai-provider-form" onSubmit={submit}>
      <fieldset>
        <legend>{t("githubAdd")}</legend>
        <div className="field">
          <label htmlFor={field("token")}>{t("githubToken")}</label>
          <input
            id={field("token")}
            type="password"
            value={draft.token}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={field("token-hint")}
            onChange={(event) => {
              change({ token: event.target.value });
            }}
          />
          <span className="hint" id={field("token-hint")}>
            {t("githubTokenHint")}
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
            {t("githubNameHint")}
          </span>
        </div>
        <label className="field-check">
          <input
            type="checkbox"
            checked={draft.enterprise}
            onChange={(event) => {
              change({ enterprise: event.target.checked });
            }}
          />
          {t("githubEnterprise")}
        </label>
        {draft.enterprise ? (
          <div className="field">
            <label htmlFor={field("server")}>{t("githubServer")}</label>
            <input
              id={field("server")}
              value={draft.server}
              spellCheck={false}
              inputMode="url"
              autoComplete="off"
              onChange={(event) => {
                change({ server: event.target.value });
              }}
            />
          </div>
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

interface GoogleDraft {
  readonly service: GoogleService;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly name: string;
}

/**
 * Google on the device with no server: the person's own OAuth client of the
 * Desktop type, its ID and secret pasted; the app connects by loopback,
 * checks the account, and keeps the client with the token to refresh it.
 */
function GoogleForm(props: FormProps) {
  const { hub, target, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<GoogleDraft>({
    service: props.service === "google-drive" ? "google-drive" : "google-calendar",
    clientId: "",
    clientSecret: "",
    name: "",
  });
  const { status, error, busy, setError, setStatus, setBusy, run } = useCheckAndAdd(
    hub,
    target,
    onAdded,
  );
  const change = (next: Partial<GoogleDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (draft.clientId.trim() === "" || draft.clientSecret.trim() === "") {
      setError(t("googleClientEmpty"));
      return;
    }
    setBusy(true);
    setError(undefined);
    setStatus(t("googleWaitingOwn"));
    void (async () => {
      try {
        const { secret, email } = await connectOwnClient({
          service: draft.service,
          clientId: draft.clientId.trim(),
          clientSecret: draft.clientSecret.trim(),
          loopback: await backend.loopback(),
          openUrl: (url) => backend.openUrl(url),
          fetch: hub.fetch,
        });
        const connection = googleConnection({
          id: "",
          name: draft.name,
          service: draft.service,
          account: email,
        });
        run(draft.service, { connection, secret });
      } catch (reason) {
        setStatus(undefined);
        setBusy(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    })();
  };

  return (
    <form className="ai-provider-form" onSubmit={submit}>
      <fieldset>
        <legend>{t("googleAdd")}</legend>
        <p className="hint">{t("googleIntro")}</p>
        <div className="field">
          <label htmlFor={field("service")}>{t("googleService")}</label>
          <select
            id={field("service")}
            value={draft.service}
            onChange={(event) => {
              change({
                service: event.target.value === "google-drive" ? "google-drive" : "google-calendar",
              });
            }}
          >
            <option value="google-calendar">{t("googleCalendar")}</option>
            <option value="google-drive">{t("googleDrive")}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={field("client")}>{t("googleClientId")}</label>
          <input
            id={field("client")}
            value={draft.clientId}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              change({ clientId: event.target.value });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={field("secret")}>{t("googleClientSecret")}</label>
          <input
            id={field("secret")}
            type="password"
            value={draft.clientSecret}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={field("secret-hint")}
            onChange={(event) => {
              change({ clientSecret: event.target.value });
            }}
          />
          <span className="hint" id={field("secret-hint")}>
            {t("googleClientHint")}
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
            {t("googleNameHint")}
          </span>
        </div>
        {status === undefined ? null : <p role="status">{status}</p>}
        {error === undefined ? null : <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {t("googleConnect")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

interface SlackDraft {
  readonly name: string;
  readonly token: string;
}

/** A Slack user token, on the device with no server: of a Slack app the person made and installed. */
function SlackTokenForm(props: FormProps) {
  const { hub, target, onAdded, onCancel } = props;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [draft, setDraft] = useState<SlackDraft>({ name: "", token: "" });
  const { status, error, busy, setError, run } = useCheckAndAdd(hub, target, onAdded);
  const change = (next: Partial<SlackDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (draft.token.trim() === "") {
      setError(t("slackTokenEmpty"));
      return;
    }
    run("slack", {
      connection: slackConnection({ id: "", name: draft.name }),
      secret: { token: draft.token.trim() },
      withAccount: (account, web) =>
        slackConnection({
          id: "",
          name: draft.name,
          account,
          ...(web === undefined ? {} : { web }),
        }),
    });
  };

  return (
    <form className="ai-provider-form" onSubmit={submit}>
      <fieldset>
        <legend>{t("slackAdd")}</legend>
        <div className="field">
          <label htmlFor={field("token")}>{t("slackToken")}</label>
          <input
            id={field("token")}
            type="password"
            value={draft.token}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={field("token-hint")}
            onChange={(event) => {
              change({ token: event.target.value });
            }}
          />
          <span className="hint" id={field("token-hint")}>
            {t("slackTokenHint")}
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
            {t("slackNameHint")}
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
  if (connection.service === "slack") {
    parts.push(t("slackAt", { host: connection.web }));
  } else if (isGoogle(connection.service)) {
    parts.push(t(connection.service === "google-calendar" ? "googleCalendarAt" : "googleDriveAt"));
  } else if (connection.service === "github") {
    parts.push(t("githubAt", { host: connection.web }));
  } else if (connection.service === "caldav") {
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

/** A form open: where it adds, and for which service. */
interface Adding {
  readonly where: Where;
  readonly service: FormService;
}

/** How often a start is asked about while the person connects in the browser, and for how long. */
const startPoll = 2000;
const startTries = 300;

/** What a start through the server's app says, in its service's words. */
interface ThroughWords {
  readonly connect: string;
  readonly waiting: string;
  connected(account: string): string;
  notConnected(reason: string): string;
}

/** The services a person connects to through the server's app. */
type ThroughService = "github" | "slack" | GoogleService;

/** A start's words: GitHub's, Slack's, or one of Google's services'. */
function throughWords(service: ThroughService, server: string): ThroughWords {
  if (service === "slack") {
    return {
      connect: t("slackConnectThrough", { server }),
      waiting: t("slackWaiting"),
      connected: (account) => t("slackConnected", { account }),
      notConnected: (reason) => t("slackNotConnected", { reason }),
    };
  }
  if (service === "github") {
    return {
      connect: t("githubConnectThrough", { server }),
      waiting: t("githubWaiting"),
      connected: (account) => t("githubConnected", { account }),
      notConnected: (reason) => t("githubNotConnected", { reason }),
    };
  }
  const name = googleName(service);
  return {
    connect: t("googleConnectThrough", { service: name, server }),
    waiting: t("googleWaiting"),
    connected: (account) => t("googleConnected", { service: name, account }),
    notConnected: (reason) => t("googleNotConnected", { service: name, reason }),
  };
}

/**
 * **Connect with GitHub through nether.example.org**, or one of Google's
 * services: the server's start, the service's page opened in the system's
 * browser, and the start asked about until the person answers on its page
 * (ADR 0090).
 */
function ConnectThrough(props: {
  readonly hub: ConnectionsHub;
  readonly service: ThroughService;
  readonly server: string;
}) {
  const { hub, service, server } = props;
  const words = throughWords(service, server);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const connect = () => {
    const through = hub.server;
    if (through === undefined) return;
    setBusy(true);
    setError(undefined);
    void (async () => {
      try {
        const started = await through.start(service);
        void backend.openUrl(started.address);
        setStatus(words.waiting);
        for (let tried = 0; tried < startTries; tried++) {
          await new Promise((resolve) => setTimeout(resolve, startPoll));
          const state = await through.startState(started.id);
          if (state.status === "connected") {
            await hub.serverChanged();
            const made = (await hub.list()).find((each) => each.id === state.connection);
            setStatus(words.connected(made?.account ?? ""));
            return;
          }
          if (state.status !== "waiting" && state.status !== "asking") {
            setStatus(undefined);
            setError(words.notConnected(state.message ?? state.status));
            return;
          }
        }
        setStatus(undefined);
      } catch (reason) {
        setStatus(undefined);
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        setBusy(false);
      }
    })();
  };
  return (
    <>
      <div className="ai-provider-actions">
        <button type="button" disabled={busy} onClick={connect}>
          {words.connect}
        </button>
      </div>
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </>
  );
}

/** One place connections are kept: its connections, with what each may do, and its forms. */
function Kept(props: {
  readonly hub: ConnectionsHub;
  readonly target: Target;
  readonly connections: readonly ListedConnection[];
  /** Whether connections may be added here. */
  readonly adds: boolean;
  readonly adding: Adding | undefined;
  readonly onAdding: (adding: Adding | undefined) => void;
  readonly act: (work: () => Promise<void>, done: string) => void;
  readonly onAdded: (connection: KeptConnection) => void;
}) {
  const { hub, target, connections, adds, adding, onAdding, act, onAdded } = props;
  const [renaming, setRenaming] = useState<string | undefined>();
  const removed = target.where === "server" ? "connectionRemovedServer" : "connectionRemoved";
  const form: FormProps = {
    hub,
    target,
    onAdded,
    onCancel: () => {
      onAdding(undefined);
    },
  };
  return (
    <>
      {connections.length === 0 ? (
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
                    {adds ? (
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
                    ) : null}
                    <button
                      type="button"
                      className="quiet"
                      id={`connection-remove-${connection.id}`}
                      aria-labelledby={`connection-remove-${connection.id} ${nameId}`}
                      onClick={() => {
                        act(() => hub.remove(connection), t(removed, { name: connection.name }));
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
      {!adds ? null : adding?.where !== target.where ? (
        <div className="ai-provider-actions">
          <button
            type="button"
            onClick={() => {
              onAdding({ where: target.where, service: "ics" });
            }}
          >
            {t("connectionAddFeed")}
          </button>
          <button
            type="button"
            onClick={() => {
              onAdding({ where: target.where, service: "caldav" });
            }}
          >
            {t("caldavAdd")}
          </button>
          {target.where === "device" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onAdding({ where: target.where, service: "github" });
                }}
              >
                {t("githubAdd")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onAdding({ where: target.where, service: "google-calendar" });
                }}
              >
                {t("googleAdd")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onAdding({ where: target.where, service: "slack" });
                }}
              >
                {t("slackAdd")}
              </button>
            </>
          ) : null}
        </div>
      ) : adding.service === "caldav" ? (
        <AccountForm {...form} />
      ) : adding.service === "github" ? (
        <TokenForm {...form} />
      ) : isGoogle(adding.service) ? (
        <GoogleForm {...form} service={adding.service} />
      ) : adding.service === "slack" ? (
        <SlackTokenForm {...form} />
      ) : (
        <FeedForm {...form} />
      )}
    </>
  );
}

export function ConnectionsSettings(props: {
  readonly hub: ConnectionsHub;
  /** The service a plugin asked to add a connection to, whose form opens. */
  readonly adding: Service | undefined;
  readonly onClose: () => void;
}) {
  const { hub, onClose } = props;
  const server = hub.server;
  const [device, setDevice] = useState<readonly ListedConnection[] | undefined>();
  const [kept, setKept] = useState<
    { readonly state: ServerState } | { readonly error: string } | undefined
  >();
  // A plugin's ask opens the device's form on the desktop, and the server's in the web app,
  // which has no form for what the device alone adds: there the server's app connects it.
  const [adding, setAdding] = useState<Adding | undefined>(
    hasForm(props.adding) && (hub.device || !deviceOnly(props.adding))
      ? { where: hub.device ? "device" : "server", service: props.adding }
      : undefined,
  );
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(() => {
    hub.onDevice().then(setDevice, (reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
    hub.serverState().then(
      (state) => {
        setKept(state === undefined ? undefined : { state });
      },
      (reason: unknown) => {
        setKept({ error: reason instanceof Error ? reason.message : String(reason) });
      },
    );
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
  const shared = {
    hub,
    adding,
    act,
    onAdding: (next: Adding | undefined) => {
      setStatus(undefined);
      setAdding(next);
    },
    onAdded: (connection: KeptConnection) => {
      setAdding(undefined);
      setStatus(t("connectionAdded", { name: connection.name }));
    },
  };
  const state = kept !== undefined && "state" in kept ? kept.state : undefined;

  return (
    <div className="settings-form ai-settings">
      <h3>{t("connectionsTab")}</h3>
      <div className="dialog-body">
        {hub.device ? (
          <>
            <p className="hint">{t("connectionsIntro")}</p>
            <h4>{t("connectionsOnDevice")}</h4>
            {device === undefined ? null : (
              <Kept
                {...shared}
                target={{ where: "device", http: hub.http }}
                connections={device}
                adds
              />
            )}
          </>
        ) : null}
        {server === undefined ? null : (
          <>
            <h4>{t("connectionsOnServer", { server: server.host })}</h4>
            <p className="hint">{t("connectionsServerIntro", { server: server.host })}</p>
            {kept !== undefined && "error" in kept ? (
              <p role="alert">{t("connectionsServerUnreachable", { reason: kept.error })}</p>
            ) : null}
            {state === undefined ? null : (
              <>
                {!state.on ? (
                  <p className="hint">{t("connectionsServerOff")}</p>
                ) : !state.keeps ? (
                  <p className="hint">{t("connectionsServerNoKey")}</p>
                ) : null}
                <Kept
                  {...shared}
                  target={{ where: "server", http: state.http }}
                  connections={state.connections.map((each) => ({
                    ...each,
                    where: "server" as const,
                  }))}
                  adds={state.on && state.keeps}
                />
                {state.on && state.apps.includes("github") ? (
                  <ConnectThrough hub={hub} service="github" server={server.host} />
                ) : null}
                {state.on && state.apps.includes("google") ? (
                  <>
                    <ConnectThrough hub={hub} service="google-calendar" server={server.host} />
                    <ConnectThrough hub={hub} service="google-drive" server={server.host} />
                  </>
                ) : null}
                {state.on && state.apps.includes("slack") ? (
                  <ConnectThrough hub={hub} service="slack" server={server.host} />
                ) : null}
              </>
            )}
          </>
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
