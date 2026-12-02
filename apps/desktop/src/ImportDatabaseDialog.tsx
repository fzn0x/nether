// Asks the person whether to import a database a plugin hands the app:
// the database it makes or updates, the rows it would make, the rows it
// would update and what changes in each. Nothing is written until they
// choose Import; the focus starts on Cancel, so Enter alone imports
// nothing.
import { useRef, useState } from "react";
import type { DatabasePlan } from "./databaseImports.ts";
import { t } from "./messages.ts";
import { useModal } from "./useModal.ts";

/** How many rows of each list the dialog names; the rest are counted. */
const shown = 30;

export function ImportDatabaseDialog(props: {
  /** The plugin's name, as its manifest gives it. */
  readonly plugin: string;
  readonly plan: DatabasePlan;
  /** Makes the plan; what it throws shows in the dialog. */
  readonly onImport: () => Promise<void>;
  readonly onCancel: () => void;
}) {
  const { plugin, plan, onImport, onCancel } = props;
  const dialog = useRef<HTMLDivElement>(null);
  useModal(dialog);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | undefined>();
  const nothing = plan.made === undefined && plan.rows.length === 0 && plan.changed.length === 0;
  const cancel = () => {
    if (!busy) onCancel();
  };

  return (
    <div
      className="switcher-backdrop"
      onMouseDown={(event) => {
        // A click outside the dialog imports nothing.
        if (event.target === event.currentTarget) cancel();
      }}
    >
      <div
        className="switcher dialog import-database-dialog"
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="import-database-title"
        aria-describedby="import-database-body"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            cancel();
          }
        }}
      >
        <h2 id="import-database-title">{t("importDatabaseTitle", { name: plan.name })}</h2>
        <div id="import-database-body">
          <p>{t("importDatabaseBy", { plugin })}</p>
          <p>
            {plan.made === undefined
              ? t("importDatabaseThere", { path: plan.path })
              : t("importDatabaseNew", { path: plan.path })}
          </p>
          {nothing ? <p>{t("importDatabaseNothing")}</p> : null}
        </div>
        {plan.rows.length === 0 ? null : (
          <section aria-label={t("importDatabaseMake", { count: plan.rows.length })}>
            <h3>{t("importDatabaseMake", { count: plan.rows.length })}</h3>
            <ul className="import-database-rows">
              {plan.rows.slice(0, shown).map((row) => (
                <li key={row.path}>{row.title}</li>
              ))}
            </ul>
            {plan.rows.length > shown ? (
              <p>{t("importDatabaseMore", { count: plan.rows.length - shown })}</p>
            ) : null}
          </section>
        )}
        {plan.changed.length === 0 ? null : (
          <section aria-label={t("importDatabaseChange", { count: plan.changed.length })}>
            <h3>{t("importDatabaseChange", { count: plan.changed.length })}</h3>
            <ul className="import-database-rows">
              {plan.changed.slice(0, shown).map((row) => (
                <li key={row.path}>
                  {row.title} <span className="muted">{row.changes.join(", ")}</span>
                </li>
              ))}
            </ul>
            {plan.changed.length > shown ? (
              <p>{t("importDatabaseMore", { count: plan.changed.length - shown })}</p>
            ) : null}
          </section>
        )}
        {plan.same === 0 ? null : <p>{t("importDatabaseSame", { count: plan.same })}</p>}
        {plan.warnings.length === 0 ? null : (
          <ul className="import-database-warnings">
            {plan.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        {failed === undefined ? null : (
          <p role="alert">{t("importDatabaseFailed", { message: failed })}</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="quiet" autoFocus disabled={busy} onClick={cancel}>
            {t("importDatabaseCancel")}
          </button>
          {nothing ? null : (
            <button
              type="button"
              className="primary"
              disabled={busy}
              aria-busy={busy}
              onClick={() => {
                setBusy(true);
                setFailed(undefined);
                onImport().catch((error: unknown) => {
                  setBusy(false);
                  setFailed(error instanceof Error ? error.message : String(error));
                });
              }}
            >
              {t("importDatabaseYes")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
