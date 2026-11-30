# Enterprise: Permissions

Advanced permissions, free and open source as every enterprise feature is,
and off until an instance admin turns **Advanced permissions** on, or
`NETHER_ENTERPRISE_PERMISSIONS` pins it (ADR 0079).

- **What a role may do** (ADR 0089): ten settings, which each built-in role
  fixes to what it has always given. Core reads them through `placeOf`
  wherever the server decides what an account may do, and gives each
  workspace's to the apps in `/api/me`, as `may`.
- **Custom roles**: `src/roles.ts`, the routes at
  `/api/workspaces/<id>/roles` where a workspace's owners make, change
  and delete its roles, 30 at most, each a base and its ten settings.
  Core gives them through its members, invitations and group mappings,
  and an account holds the most of its own role and its groups'.

- **Groups' grants**: `src/groups.ts`, the routes where a workspace's
  roles that manage members make its own groups, and where anyone with
  full access to a teamspace or a shared page grants it to a group. Core
  reads the grants in `accessible()` and settles places through
  `groupChanged()`.
- **The console**: `src/console.ts`, a directory's groups offered to
  workspaces for access alone, and what turning the feature off changes.

- **Sharing domains**: `src/sharing.ts`, the owners' domains and Remove
  those outside, and the console's domains for every workspace and for
  one set apart. Core holds the rules wherever access is given, in
  `apps/server/src/sharing.ts`.

Roadmap: Phase 5, enterprise, mobile and scale.
