// Asks whether a CalDAV connection may reach another origin its server
// named, as iCloud keeps an account's calendars at another host than the
// address typed (ADR 0090). Allowed, the connection's user name and
// password go there too, so the dialog says so. The focus starts on
// Don't allow, so Enter alone allows nothing.
import { useRef } from "react";
import { t } from "./messages.ts";
import { useModal } from "./useModal.ts";

export function AllowOriginDialog(props: {
  /** The connection's name, and the address it was added with. */
  readonly name: string;
  readonly address: string;
  /** The origin its server named, as `https://p42-caldav.icloud.com`. */
  readonly origin: string;
  readonly onAnswer: (allowed: boolean) => void;
}) {
  const { name, address, origin, onAnswer } = props;
  const dialog = useRef<HTMLDivElement>(null);
  useModal(dialog);
  const host = new URL(origin).host;

  return (
    <div
      className="switcher-backdrop"
      onMouseDown={(event) => {
        // A click outside the dialog allows nothing.
        if (event.target === event.currentTarget) onAnswer(false);
      }}
    >
      <div
        className="switcher dialog allow-origin-dialog"
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="allow-origin-title"
        aria-describedby="allow-origin-body"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onAnswer(false);
          }
        }}
      >
        <h2 id="allow-origin-title">{t("allowOriginTitle", { name, host })}</h2>
        <p id="allow-origin-body">
          {t("allowOriginBody", { name, address: new URL(address).host, origin })}
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="quiet"
            autoFocus
            onClick={() => {
              onAnswer(false);
            }}
          >
            {t("allowOriginNo")}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              onAnswer(true);
            }}
          >
            {t("allowOriginYes")}
          </button>
        </div>
      </div>
    </div>
  );
}
