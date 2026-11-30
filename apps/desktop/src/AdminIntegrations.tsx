// The admin console's Integrations section (ADR 0090): the organization's
// own OAuth apps at the services Nether's integrations reach, GitHub,
// Google and Slack, each its client's ID, its secret, written and never shown again,
// and, for GitHub, its address, github.com's or an Enterprise Server's;
// with the callback address to register at the service. An app the
// environment pins shows as set by its variables, with no control. It is
// in every build, as the Features page is, since integrations are not an
// enterprise feature.
import { type SyntheticEvent, useCallback, useEffect, useId, useState } from "react";
import { type MessageKey, t } from "./messages.ts";
import { messageOf, webFetch, webServer } from "./web.ts";

interface IntegrationApp {
  readonly service: string;
  readonly pinned: boolean;
  readonly clientId: string;
  readonly hasSecret: boolean;
  readonly url: string;
  readonly callback: string | null;
}

interface Apps {
  readonly on: boolean;
  readonly keepsSecrets: boolean;
  readonly publicUrl: string | null;
  readonly apps: readonly IntegrationApp[];
}

function isApp(value: unknown): value is IntegrationApp {
  const app = value as Partial<IntegrationApp> | null;
  return (
    typeof app?.service === "string" &&
    typeof app.pinned === "boolean" &&
    typeof app.clientId === "string" &&
    typeof app.hasSecret === "boolean" &&
    typeof app.url === "string"
  );
}

/** The services the console sets an app for, each with its own words. */
type AppService = "github" | "google" | "slack";

const appWords: Readonly<
  Record<
    AppService,
    {
      readonly title: string;
      readonly intro: MessageKey;
      readonly secretHint: MessageKey;
      readonly saved: MessageKey;
      readonly removed: MessageKey;
    }
  >
> = {
  github: {
    title: "GitHub",
    intro: "adminIntegrationsGitHubIntro",
    secretHint: "adminIntegrationsSecretHint",
    saved: "adminIntegrationsSaved",
    removed: "adminIntegrationsRemoved",
  },
  google: {
    title: "Google",
    intro: "adminIntegrationsGoogleIntro",
    secretHint: "adminIntegrationsGoogleSecretHint",
    saved: "adminIntegrationsGoogleSaved",
    removed: "adminIntegrationsGoogleRemoved",
  },
  slack: {
    title: "Slack",
    intro: "adminIntegrationsSlackIntro",
    secretHint: "adminIntegrationsSlackSecretHint",
    saved: "adminIntegrationsSlackSaved",
    removed: "adminIntegrationsSlackRemoved",
  },
};

/** An app's row: GitHub's with its address, Google's without, since its app is at Google's. */
function AppForm(props: {
  readonly service: AppService;
  readonly app: IntegrationApp;
  readonly keepsSecrets: boolean;
  readonly onSaved: () => void;
}) {
  const { service, app, keepsSecrets, onSaved } = props;
  const words = appWords[service];
  const github = service === "github";
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [clientId, setClientId] = useState(app.clientId);
  const [secret, setSecret] = useState("");
  const [url, setUrl] = useState(app.url);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const send = (method: "PUT" | "DELETE", done: string) => {
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    webFetch(`${webServer}/api/instance/integrations/${service}`, {
      method,
      ...(method === "PUT"
        ? {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              clientId: clientId.trim(),
              ...(github ? { url: url.trim() } : {}),
              ...(secret === "" ? {} : { secret }),
            }),
          }
        : {}),
    })
      .then(async (answer) => {
        if (!answer.ok) throw new Error(await messageOf(answer));
        setSecret("");
        setStatus(done);
        onSaved();
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    send("PUT", t(words.saved));
  };

  return (
    <form className="admin-sso-form" aria-labelledby={field("title")} onSubmit={submit}>
      <h3 id={field("title")}>{words.title}</h3>
      <p className="hint">{t(words.intro)}</p>
      {app.callback === null ? (
        <p className="hint">{t("adminIntegrationsNoPublicUrl")}</p>
      ) : (
        <div className="field">
          <label htmlFor={field("callback")}>{t("adminIntegrationsCallback")}</label>
          <input id={field("callback")} value={app.callback} readOnly />
        </div>
      )}
      {app.pinned ? (
        <p className="hint">
          {github
            ? t("adminIntegrationsPinned", { id: app.clientId, url: app.url })
            : t(
                service === "slack"
                  ? "adminIntegrationsSlackPinned"
                  : "adminIntegrationsGooglePinned",
                { id: app.clientId },
              )}
        </p>
      ) : !keepsSecrets ? (
        <p className="hint">{t("adminIntegrationsNoKey")}</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor={field("id")}>{t("adminIntegrationsClientId")}</label>
            <input
              id={field("id")}
              value={clientId}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setClientId(event.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor={field("secret")}>{t("adminIntegrationsSecret")}</label>
            <input
              id={field("secret")}
              type="password"
              value={secret}
              autoComplete="off"
              aria-describedby={field("secret-hint")}
              onChange={(event) => {
                setSecret(event.target.value);
              }}
            />
            <span className="hint" id={field("secret-hint")}>
              {t(app.hasSecret ? "adminIntegrationsSecretKept" : words.secretHint)}
            </span>
          </div>
          {!github ? null : (
            <div className="field">
              <label htmlFor={field("url")}>{t("adminIntegrationsUrl")}</label>
              <input
                id={field("url")}
                value={url}
                inputMode="url"
                spellCheck={false}
                aria-describedby={field("url-hint")}
                onChange={(event) => {
                  setUrl(event.target.value);
                }}
              />
              <span className="hint" id={field("url-hint")}>
                {t("adminIntegrationsUrlHint")}
              </span>
            </div>
          )}
          <div className="dialog-actions">
            {app.hasSecret ? (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  send("DELETE", t(words.removed));
                }}
              >
                {t("adminIntegrationsRemove")}
              </button>
            ) : null}
            <button type="submit" className="primary" disabled={busy || clientId.trim() === ""}>
              {t("save")}
            </button>
          </div>
        </>
      )}
      {status === undefined ? null : <p role="status">{status}</p>}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </form>
  );
}

export function IntegrationsSection() {
  const [apps, setApps] = useState<Apps | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    const answer = await webFetch(`${webServer}/api/instance/integrations`);
    if (!answer.ok) throw new Error(await messageOf(answer));
    const body = (await answer.json()) as Partial<Record<keyof Apps, unknown>>;
    setApps({
      on: body.on === true,
      keepsSecrets: body.keepsSecrets === true,
      publicUrl: typeof body.publicUrl === "string" ? body.publicUrl : null,
      apps: Array.isArray(body.apps) ? body.apps.filter(isApp) : [],
    });
  }, []);

  useEffect(() => {
    load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [load]);

  const reload = () => {
    load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  };
  return (
    <section className="admin-section" aria-labelledby="admin-integrations">
      <h2 id="admin-integrations">{t("adminIntegrations")}</h2>
      <p className="hint">{t("adminIntegrationsIntro")}</p>
      {apps !== undefined && !apps.on ? <p className="hint">{t("adminIntegrationsOff")}</p> : null}
      {apps === undefined
        ? null
        : (["github", "google", "slack"] as const).map((service) => {
            const app = apps.apps.find((each) => each.service === service);
            return app === undefined ? null : (
              <AppForm
                key={`${service} ${app.clientId} ${app.url} ${String(app.hasSecret)}`}
                service={service}
                app={app}
                keepsSecrets={apps.keepsSecrets}
                onSaved={reload}
              />
            );
          })}
      {error === undefined ? null : <p role="alert">{error}</p>}
    </section>
  );
}
