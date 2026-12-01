# Phase 5 report: Enterprise, mobile and scale

- Date: 2026-12-02
- Gate: a self-hosted install runs air-gapped, with single sign-on and
  audit logs on, and no license key. It runs in CI on every change since
  [#313](https://github.com/fzn0x/nether/pull/313): the server's image,
  PostgreSQL, Valkey and Keycloak on a Docker network with no route out,
  where someone signs in through Keycloak and the audit log records it.

Phase 5 is done, and with it the six phases of the
[roadmap](../roadmap.md#phase-5-enterprise-mobile-and-scale). Every
enterprise feature is in every image, free and open source, and off until
an admin turns it on: single sign-on, SCIM and LDAP, audit logs, data
policies, advanced permissions, the admin console, high availability with
the Helm chart, and private AI endpoints. The phones have apps of their
own, and GitHub, Google, Slack and calendars come in as plugins. Every
task on the roadmap is ticked. Version 0.3.0 ships it.

## What shipped

| Feature | Pull request | Notes |
| --- | --- | --- |
| Headroom in opening the app | [#217](https://github.com/fzn0x/nether/pull/217) | The index's files sent from Go as one JSON text, not 250,000 values: the last note shows at about 990 ms, against 1,440 |
| The enterprise switch and the admin console | [#175](https://github.com/fzn0x/nether/pull/175), [#178](https://github.com/fzn0x/nether/pull/178), [#181](https://github.com/fzn0x/nether/pull/181) | Every module in every image, each off until switched on in the console at `/admin` or pinned by the environment; the Features, Usage, Workspaces and Security pages ([ADRs 0079](../adr/0079-enterprise-features-are-in-every-image-off-and-switched-in-the-console-or-pinned-by-the-environment.md), [0083](../adr/0083-the-console-lists-every-workspace-and-an-instance-admin-may-set-its-members-roles.md), [0084](../adr/0084-the-consoles-security-page-sets-session-lengths-sign-in-limits-and-email-codes-unless-the-environment-does.md)) |
| Single sign-on | [#184](https://github.com/fzn0x/nether/pull/184), [#189](https://github.com/fzn0x/nether/pull/189), [#225](https://github.com/fzn0x/nether/pull/225), [#227](https://github.com/fzn0x/nether/pull/227) | SAML 2.0 and OpenID Connect providers bound to email domains, and required at their domains or of everyone; Keycloak in CI, Okta and Entra ID by answers shaped as theirs, and a form for admins to report how theirs went ([ADR 0080](../adr/0080-single-sign-on-binds-saml-and-oidc-providers-to-email-domains-and-enforcement-refuses-other-ways-in.md)) |
| Audit logs | [#182](https://github.com/fzn0x/nether/pull/182), [#209](https://github.com/fzn0x/nether/pull/209) | Every sign-in, permission change, share, export and deletion, in an append-only log chained by hashes, searched in the console and sent to a SIEM by syslog over TLS or a signed webhook ([ADR 0081](../adr/0081-audit-events-come-from-a-hook-the-server-emits-kept-in-a-chained-append-only-log-and-sent-to-a-siem.md)) |
| High availability and the Helm chart | [#183](https://github.com/fzn0x/nether/pull/183), [#187](https://github.com/fzn0x/nether/pull/187), [#193](https://github.com/fzn0x/nether/pull/193), [#195](https://github.com/fzn0x/nether/pull/195), [#199](https://github.com/fzn0x/nether/pull/199), [#201](https://github.com/fzn0x/nether/pull/201), [#206](https://github.com/fzn0x/nether/pull/206) | Stores in the order they commit, a lock and hourly jobs shared by the nodes, sockets closed on every node, migrations a release apart, and two processes failing over with no lost edit; the chart upgraded on a kind cluster with no request failed ([ADR 0082](../adr/0082-several-nodes-share-sync-through-valkey-take-their-order-from-postgresql-and-roll-out-one-at-a-time.md)) |
| Private AI endpoints | [#185](https://github.com/fzn0x/nether/pull/185) | AI kept to the addresses an instance admin approves, in every app and the relay ([ADR 0086](../adr/0086-ai-is-locked-to-the-endpoints-an-instance-admin-approves-in-the-apps-and-the-relay.md)) |
| Data policies | [#186](https://github.com/fzn0x/nether/pull/186), [#191](https://github.com/fzn0x/nether/pull/191), [#194](https://github.com/fzn0x/nether/pull/194), [#198](https://github.com/fzn0x/nether/pull/198) | Share links, sites and export narrowed, history and trash kept for a workspace's days, and legal hold, enforced by the server and followed by the apps ([ADR 0088](../adr/0088-data-policies-set-a-workspaces-retention-legal-hold-public-sharing-and-export-over-its-owners.md)) |
| SCIM and LDAP | [#192](https://github.com/fzn0x/nether/pull/192), [#202](https://github.com/fzn0x/nether/pull/202), [#208](https://github.com/fzn0x/nether/pull/208), [#215](https://github.com/fzn0x/nether/pull/215), [#230](https://github.com/fzn0x/nether/pull/230) | Deactivation first; SCIM users and groups from Okta and Entra ID; the LDAP pull from Active Directory or OpenLDAP, a preview first and a large deactivation held; OpenLDAP and a Samba domain controller in CI ([ADR 0085](../adr/0085-a-directory-provisions-accounts-and-groups-by-scim-or-an-ldap-pull-and-deprovisioning-deactivates-before-it-removes.md)) |
| The mobile apps | [#188](https://github.com/fzn0x/nether/pull/188), [#204](https://github.com/fzn0x/nether/pull/204), [#207](https://github.com/fzn0x/nether/pull/207), [#226](https://github.com/fzn0x/nether/pull/226), [#235](https://github.com/fzn0x/nether/pull/235), [#239](https://github.com/fzn0x/nether/pull/239), [#240](https://github.com/fzn0x/nether/pull/240) | The page laid out for phones; Android and iOS apps with vaults on the phone, signing in and sync, quick capture and the share sheet; a signed APK on each release, and iOS built free with your own Apple ID ([ADR 0087](../adr/0087-the-mobile-apps-run-the-shared-page-in-capacitor-with-each-vaults-files-and-index-on-the-phone.md)) |
| Advanced permissions | [#211](https://github.com/fzn0x/nether/pull/211), [#229](https://github.com/fzn0x/nether/pull/229), [#288](https://github.com/fzn0x/nether/pull/288), [#294](https://github.com/fzn0x/nether/pull/294), [#299](https://github.com/fzn0x/nether/pull/299), [#300](https://github.com/fzn0x/nether/pull/300), [#302](https://github.com/fzn0x/nether/pull/302), [#303](https://github.com/fzn0x/nether/pull/303) | What a role may do in ten settings; custom roles; groups granted teamspaces and pages; sharing kept within a workspace's email domains, on the server, in the apps and in the console ([ADR 0089](../adr/0089-custom-roles-adjust-a-built-in-role-groups-are-granted-teamspaces-and-pages-and-a-workspace-may-share-only-within-its-domains.md)) |
| Integrations | [#216](https://github.com/fzn0x/nether/pull/216), [#285](https://github.com/fzn0x/nether/pull/285), [#293](https://github.com/fzn0x/nether/pull/293), [#298](https://github.com/fzn0x/nether/pull/298), [#301](https://github.com/fzn0x/nether/pull/301), [#304](https://github.com/fzn0x/nether/pull/304), [#305](https://github.com/fzn0x/nether/pull/305) | Built-in plugins in the sandbox: calendars from ICS feeds, CalDAV and Google Calendar; GitHub's issues and pull requests; Google Drive; Slack's messages; and notifications through webhooks Slack and Mattermost read; each secret in the keychain or sealed on the server, through the organization's own OAuth apps ([ADR 0090](../adr/0090-integrations-are-built-in-plugins-that-run-apart-and-reach-each-service-through-a-connection-the-app-keeps.md)) |
| The gate | [#313](https://github.com/fzn0x/nether/pull/313) | `deploy/docker/gate.mjs`, in CI's Docker compose job |
| Releases | [#243](https://github.com/fzn0x/nether/pull/243), [#252](https://github.com/fzn0x/nether/pull/252), [#270](https://github.com/fzn0x/nether/pull/270) to [#280](https://github.com/fzn0x/nether/pull/280) | 0.2.0, and 0.2.1's downloads: Arm64 builds for Windows and Linux, a portable zip, rpm, AppImage and Flatpak, install scripts, Homebrew and Scoop ([ADR 0091](../adr/0091-homebrew-and-scoop-installs-update-themselves-and-their-package-manager-updates-them-too.md)), and the web clipper and the APK attached to each release |
| Fixes | [#176](https://github.com/fzn0x/nether/pull/176), [#200](https://github.com/fzn0x/nether/pull/200), [#203](https://github.com/fzn0x/nether/pull/203), [#205](https://github.com/fzn0x/nether/pull/205), [#273](https://github.com/fzn0x/nether/pull/273), [#287](https://github.com/fzn0x/nether/pull/287), [#295](https://github.com/fzn0x/nether/pull/295), [#297](https://github.com/fzn0x/nether/pull/297), [#311](https://github.com/fzn0x/nether/pull/311) | Encrypted edits made at once on two devices; pages that stop being shared on their own; a file listed elsewhere while it was sent; a share arriving while another's sheet closes; keys typed after a picked mention; a feature switched on seen at once; and a large vault watched by its folders |
| Tests and CI | [#180](https://github.com/fzn0x/nether/pull/180), [#196](https://github.com/fzn0x/nether/pull/196), [#197](https://github.com/fzn0x/nether/pull/197), [#210](https://github.com/fzn0x/nether/pull/210), [#228](https://github.com/fzn0x/nether/pull/228), [#231](https://github.com/fzn0x/nether/pull/231), [#236](https://github.com/fzn0x/nether/pull/236), [#237](https://github.com/fzn0x/nether/pull/237), [#245](https://github.com/fzn0x/nether/pull/245), [#247](https://github.com/fzn0x/nether/pull/247), [#249](https://github.com/fzn0x/nether/pull/249), [#282](https://github.com/fzn0x/nether/pull/282), [#291](https://github.com/fzn0x/nether/pull/291) | Timing tests made steady, at most four workers where a suite starts a database, every run on main finished, the release workflow's dry run, and downloads tried again before a job fails |
| The guide | [#212](https://github.com/fzn0x/nether/pull/212), [#233](https://github.com/fzn0x/nether/pull/233), [#234](https://github.com/fzn0x/nether/pull/234), [#242](https://github.com/fzn0x/nether/pull/242), [#254](https://github.com/fzn0x/nether/pull/254), [#284](https://github.com/fzn0x/nether/pull/284), [#309](https://github.com/fzn0x/nether/pull/309) | The readme as a usual open-source readme, and each release's notes and install pages |

Most items came in parts, each its own pull request. Advanced permissions
and the integrations were built side by side, by agents in worktrees of
their own, in seven parts each.

## The gate

`deploy/docker/gate.mjs` runs in CI's Docker compose job on every change,
on the image the job built, after the compose check. It starts
`deploy/docker/gate/compose.yml`: the server's image, PostgreSQL 18,
Valkey 9 and Keycloak 26, on a Docker network marked `internal`, which has
no route out.

- **Air-gapped.** The server cannot reach the internet: a request to
  `github.com` by name and to `1.1.1.1` by address both fail from inside
  its container. The server starts, migrates and logs its setup code with
  nothing outside.
- **No license key.** Single sign-on and audit logs are on by
  `NETHER_ENTERPRISE_SSO` and `NETHER_ENTERPRISE_AUDIT` alone. The
  console's features read both on and pinned. There is no key to give.
- **Single sign-on.** A driver on the same network sets the server up,
  adds Keycloak's realm as an OpenID Connect provider for `corp.example`,
  and signs Grace in as the web app does: the server's PKCE flow, Keycloak's
  own login form, the callback, and the code redeemed for a session that
  `/api/me` gives as hers.
- **Audit logs.** The log has her sign-in, a success, by single sign-on.

Its first green run was
[CI run 46541211535](https://github.com/fzn0x/nether/actions/runs/46541211535).

## Measured

On the maintainer's Windows 11 machine, as
[ADR 0017](../adr/0017-measure-performance-before-each-gate-not-in-ci.md)
has the harnesses run before each gate: the reference vault of 50,000
notes, 10,000 for the graph; and for sync, the server in Docker Desktop
with PostgreSQL and Valkey limited to 2 vCPU and 4 GB together. The bench
and the desktop app ran on 2026-11-30, the app three times with #311's
fix; the page in Chromium and sync ran on 2026-12-02, on main at
[d12a0dc](https://github.com/fzn0x/nether/commit/d12a0dc). What merged
between them touches nothing they measure.

| Target | Phase 5 | Phase 4 | Limit |
| --- | --- | --- | --- |
| Title search, p95 | 24.1 ms | 25.7 ms | 50 ms |
| Full-text search, p95 | 75 ms | 76.7 ms | 300 ms |
| Reading and parsing a note, p95 | 4.5 ms | 6 ms | 100 ms |
| Switching notes, click to frame, p95 | 40.3 ms | 36.6 ms | 100 ms |
| Typing, key to frame, p95 | 16 ms | 16 ms | 16 ms |
| Opening to the last note, median of 3 | 915 ms | 1.38 s | 1.5 s |
| Idle memory after 60 s, median of 3 | 267.5 MB | 292 MB | 300 MB |
| A note another app writes, picked up, median of 3 | 228 ms | 120 ms | 2 s |
| The graph of 10,000 notes, shown | 345 ms | 348 ms | 3 s |
| The graph, frames while laid out, p95 | 16.8 ms | 16.8 ms | 33.4 ms |
| The graph, frames while zooming, p95 | 16.7 ms | 16.8 ms | 33.4 ms |
| Co-editing, a word to the others' clients, p95, 200 people | 4 ms | 4 ms | 200 ms |

**Opening the app** gained the 450 ms that
[#217](https://github.com/fzn0x/nether/pull/217) found at the phase's
start, and kept it through the phase: 915 ms at the median, from 862 to
1,083 ms. **Idle memory** is 267.5 MB, from 264 to 303 MB, the highest
the first run after the app was built.

**Picking up another app's edit** found a bug on the way. The harness
first measured it before the watch had started: on Windows a vault this
large was followed file by file, which took minutes to start, and an edit
made in that time was missed
([#310](https://github.com/fzn0x/nether/issues/310)). Since
[#311](https://github.com/fzn0x/nether/pull/311), when following every
file does not start within a second, the vault is watched by its folders,
which starts at once, and the app reads the folder a change names. That is
slower per edit than Phase 4's 120 ms, and well within the limit.

Sync under load (`pnpm --filter @nether/perf sync --build`): 200 people for
120 s, ten to a note on 20 notes, 7,979 words, at 2 ms at the median, 5 ms
at the 99th percentile and 11 ms at most. The server used 0.06 of a core
on average and 0.16 at most, and 245 MiB of memory at most, against 157
MiB in Phase 4; PostgreSQL 102 MiB. No note differed between clients and no word was lost.

## Deferred

- **The live check of the integrations** against real GitHub, Google,
  Slack, iCloud and Fastmail accounts, which needs the maintainer's own
  ([#306](https://github.com/fzn0x/nether/issues/306), for 0.3.1). CI
  checks them against Radicale and fakes shaped as each service answers.
  GitHub's API was read live by the plugin's own code on 2026-12-01, and a
  real Mattermost took the webhooks' posts on 2026-12-02.
- **GitHub's issues and pull requests as database rows**
  ([#307](https://github.com/fzn0x/nether/issues/307), for 0.3.1).
- **The phone apps' numbers.** ADR 0087's targets are to be measured on a
  mid-range phone, which the gate's run did not have.
- **The stores.** The APK is on each release and iOS builds free from
  the source. Store listings, an iOS build anyone can install, and the
  App Group's registration need the maintainer's developer accounts.
- **Single sign-on on Okta and Entra ID tenants**, which CI checks by
  answers shaped as theirs. Admins report how their own went through the
  provider report form ([#225](https://github.com/fzn0x/nether/pull/225)).
- **From earlier phases, still deferred**: the items Phase 4's report
  lists.

## Known issues

- **A note another app writes** on a very large vault on Windows is read
  by its folder, not its file: about 230 ms, against 120 ms when each file
  is followed.
- **Idle memory has 32 MB of margin** at the median, and a new build's
  first run can come close to the limit.

## Next

Version 0.3.0 releases Phase 5, and 0.3.1 follows with the live check
and GitHub's rows. Then [0.4.0](https://github.com/fzn0x/nether/issues/292) moves the desktop app
to Qt Quick with a Rust core, for speed and memory, keeping the vault
format and every feature.
