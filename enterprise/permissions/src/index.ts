// The `permissions` enterprise feature (ADR 0089): custom roles, groups'
// access to teamspaces and pages, and sharing within a workspace's domains.
// Core reads what each role may do wherever the server decides, through
// `placeOf`, and enforces it; this module gives the workspaces their routes
// to manage what the feature adds: their custom roles, their own groups and
// groups' grants; and the console its offers of groups to workspaces.
import type { EnterpriseModule } from "@nether/server/src/enterprise.ts";
import { registerConsole } from "./console.ts";
import { registerGroups } from "./groups.ts";
import { registerRoles } from "./roles.ts";
import { registerSharing } from "./sharing.ts";

export const permissionsModule: EnterpriseModule = {
  feature: "permissions",
  plugin: (app, context) => {
    registerRoles(app, context);
    registerGroups(app, context);
    registerConsole(app, context);
    registerSharing(app, context);
    return Promise.resolve();
  },
};
