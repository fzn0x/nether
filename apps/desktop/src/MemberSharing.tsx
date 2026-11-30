// A workspace's sharing domains, in the Members dialog, for its owners (ADR
// 0089): the domains it shares within, or the instance admin's setting and
// why it holds; the people outside them; and Remove those outside, which
// takes away the places of everyone outside them whose place is their own,
// keeping an active owner. Published sites are public: the domains do not
// touch them.
import { useState } from "react";
import { backend } from "./backend.ts";
import { t } from "./messages.ts";
import { type WorkspaceSharing, removeOutside, setWorkspaceDomains } from "./server.ts";
import { typedDomains } from "./sharingDomains.ts";
import type { VaultLink } from "./sync.ts";

export function MemberSharing(props: {
  readonly link: VaultLink;
  /** The workspace's sharing, as the dialog last read it; a new reading starts the field again. */
  readonly sharing: WorkspaceSharing;
  readonly busy: boolean;
  /** Runs a change, saying what it came to; the dialog shows its failure, and reads its members again. */
  readonly act: (work: () => Promise<string>) => void;
  readonly token: () => Promise<string>;
}) {
  const { link, sharing, busy, act, token } = props;
  const { server, workspaceId } = link;
  const [draft, setDraft] = useState(sharing.domains.join(", "));
  const [removing, setRemoving] = useState(false);
  const admins = sharing.setBy === "instance" || sharing.setBy === "every";
  const holds = sharing.holds;
  const removable = sharing.outside.filter((person) => person.own);
  return (
    <section aria-labelledby="sharing-title">
      <h3 id="sharing-title">{t("sharingTitle")}</h3>
      {admins ? (
        <p>
          {holds === null
            ? t("sharingSetApartAnyone")
            : t(sharing.setBy === "every" ? "sharingSetEvery" : "sharingSetApart", {
                domains: holds.join(", "),
              })}
        </p>
      ) : (
        <form
          className="unit-add"
          onSubmit={(event) => {
            event.preventDefault();
            const domains = typedDomains(draft);
            act(async () => {
              await setWorkspaceDomains(
                backend.serverFetch,
                server,
                await token(),
                workspaceId,
                domains,
              );
              return domains.length === 0
                ? t("sharingAnyoneNow")
                : t("sharingDomainsNow", { domains: domains.join(", ") });
            });
          }}
        >
          <label className="field">
            {t("sharingDomains")}
            <input
              type="text"
              value={draft}
              autoComplete="off"
              aria-describedby="sharing-hint"
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <span id="sharing-hint" className="hint">
              {sharing.offered.length === 0
                ? t("sharingDomainsHint")
                : t("sharingDomainsOffered", { domains: sharing.offered.join(", ") })}
            </span>
          </label>
          <button type="submit" disabled={busy}>
            {t("sharingSave")}
          </button>
        </form>
      )}
      {holds === null ? null : <p className="hint">{t("sharingSitesPublic")}</p>}
      {sharing.outside.length === 0 ? null : (
        <>
          <h4 id="sharing-outside">{t("sharingOutsideTitle")}</h4>
          <ul className="member-list" aria-labelledby="sharing-outside">
            {sharing.outside.map((person) => (
              <li key={person.id}>
                <span className="member-name">{person.name}</span>
                <span className="hint">
                  {person.own ? person.email : t("sharingOutsideByGroup", { email: person.email })}
                </span>
              </li>
            ))}
          </ul>
          {removable.length === 0 ? null : removing ? (
            <span className="trash-actions" role="group" aria-label={t("sharingRemoveSure")}>
              <span>{t("sharingRemoveSure")}</span>
              <button
                type="button"
                className="quiet danger"
                disabled={busy}
                onClick={() => {
                  setRemoving(false);
                  act(async () => {
                    const count = await removeOutside(
                      backend.serverFetch,
                      server,
                      await token(),
                      workspaceId,
                    );
                    return t("sharingRemoved", { count });
                  });
                }}
              >
                {t("sharingRemove")}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setRemoving(false);
                }}
              >
                {t("cancel")}
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="quiet danger"
              disabled={busy}
              onClick={() => {
                setRemoving(true);
              }}
            >
              {t("sharingRemove")}
            </button>
          )}
        </>
      )}
    </section>
  );
}
