// Provisioning (ADR 0085), the `scim` enterprise feature: directories an
// instance admin adds on the console's Directories page. A SCIM client, as
// Okta or Entra ID, makes, changes, deactivates and removes the accounts
// at its domains through its own address and token; an LDAP directory,
// as Active Directory or OpenLDAP, is read by the server on a schedule,
// its people and groups provisioned the same way, and those it no longer
// returns deactivated. Core enforces deactivation whether the feature is
// on or off; its routes answer only while it is on, and its tables are in
// every schema, as the module is in every image (ADR 0079).
import type { EnterpriseModule } from "@nether/server/src/enterprise.ts";
import type { Resolver } from "@nether/server/src/outbound.ts";
import { registerConsole } from "./console.ts";
import { listDirectories } from "./directories.ts";
import { registerLdapConsole } from "./ldapConsole.ts";
import { LdapRuns, type ReadLdap, dueDirectories } from "./ldapRuns.ts";
import { registerScim } from "./scim.ts";

/** How often the server looks for tokens that end soon. */
const checkEvery = 86_400_000;

/** Days before a token ends that the server's log warns of it, each day. */
const warnDays = 7;

/** How often the server looks for LDAP directories whose run is due. */
const ldapEvery = 60_000;

/** What a test gives the module in place of the network. */
export interface ScimOptions {
  /** Reads an LDAP directory instead of reaching it. */
  readonly readLdap?: ReadLdap;
  /** Gives a directory's host's addresses instead of the system's resolver. */
  readonly resolve?: Resolver;
}

/** The module, with what a test gives it. */
export function scimModuleWith(options: ScimOptions = {}): EnterpriseModule {
  return {
    feature: "scim",
    plugin: (
      app,
      { db, config, isOn, whenOn, events, disconnect, dataPolicies, security, every, permissions },
    ) => {
      const runs = new LdapRuns({
        db,
        config,
        events,
        disconnect,
        log: app.log,
        permissions,
        ...(options.readLdap === undefined ? {} : { read: options.readLdap }),
        ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
      });
      // A run stops between batches when the server does; the next finishes it.
      app.addHook("onClose", () => runs.stop());

      registerConsole(app, { db, config, events, security, disconnect, whenOn, permissions });
      registerLdapConsole(app, { db, config, events, runs, whenOn });
      registerScim(app, { db, config, events, disconnect, dataPolicies, whenOn, permissions });

      // Each day, on one node, the last week of a token is in the server's
      // log, so provisioning does not stop by surprise.
      every("scim.tokens", checkEvery, async () => {
        if (!(await isOn())) return;
        for (const directory of await listDirectories(db)) {
          const ends = directory.token?.expiresAt;
          if (ends === undefined) continue;
          const left = ends.getTime() - Date.now();
          if (left > warnDays * 86_400_000) continue;
          app.log.warn(
            { directory: directory.id, expiresAt: ends.toISOString() },
            left <= 0
              ? "A SCIM directory's token has ended: make a new one on the console's Directories page"
              : "A SCIM directory's token ends within a week: make a new one on the console's Directories page",
          );
        }
      });

      // Each minute, on one node, the LDAP directories whose time has come
      // start their runs, each claimed so no other node reads it meanwhile.
      every("scim.ldap", ldapEvery, async () => {
        if (!(await isOn())) return;
        for (const id of await dueDirectories(db)) await runs.start(id, { scheduled: true });
      });
      return Promise.resolve();
    },
  };
}

export const scimModule: EnterpriseModule = scimModuleWith();

export { tokenPrefix } from "./directories.ts";
