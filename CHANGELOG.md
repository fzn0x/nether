# Changelog

All notable changes to Nether are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2026-12-18

### Added

- GitHub issues and pull requests import as a database (#307). **Import
  as database** below a `github` block's table makes a note for each, with
  its number, type, state, repository, author, labels, assignees, last
  change and link, and its description as text. Importing again refreshes
  GitHub's fields and keeps your text and properties.
- Plugins can add buttons below their code blocks and import databases
  (#307). A code block's drawing offers up to four actions, and
  `context.vault.importDatabase` hands the app a database's rows, which
  the person sees before anything is written. Importing the same source
  again finds its rows by a property and updates them, keeping their text
  and other properties. Plugin API 0.1.5.

### Changed

- The guide is shorter and starts from tasks (#321): 22 pages in five
  groups, Get started, Use Nether, Share and sync, Run a server and
  Developers, in about half the words. The old pages redirect to the page
  that took them in.
- Nether is under the MIT license from this release on, instead of the
  AGPL-3.0-or-later (#325). Releases up to 0.3.0 stay under the AGPL. The
  license scan now refuses dependencies under the GPL or the AGPL.

### Fixed

- A Notion export imports as one database, not two folders and a
  database (#335). A table and its folder of rows, or a page and its
  folder of subpages, now go together by Notion's ID rather than by name.
  A row whose title Notion writes differently on its page and in its
  table, such as `@Today` and the date, stays one row with the table's
  title as its alias. The `Export-…` folder Notion wraps the export in and
  its `index.html` stay behind. A link to a linked view goes to its page.
  A database shows the columns of the view it was exported from.

## [0.3.0] - 2026-12-02

### Added

- Integrations begin with calendars (ADR 0090, part 1). A Connections tab
  in the settings keeps your accounts at other services on this device,
  each secret in the system's keychain, starting with ICS feeds, as
  Google Calendar's secret address: only a feed's host shows, and a feed
  is checked before it is added. The Calendar plugin, off until a vault
  turns it on, shows a feed's events in a `calendar` code block and in an
  Events panel beside a note, for a daily note's day or today, and adds
  them to the note as a Markdown list. Recurrences, their exceptions and
  time zones are read by ical.js. It is the first of Nether's own plugins
  to run apart, in the sandbox, written only against the plugin API, and
  it reaches its feeds only through the app, which adds the secret to the
  request and never hands it over. The plugin API, now 0.1.1, gains
  `connection:<service>` permissions, which only Nether's own plugins may
  use for now, `context.connections`, `context.http`, `context.store`,
  and the note a code block or panel is drawn for, with a daily note's
  day (#223, part 1).
- Advanced permissions, second part: custom roles on the server. A
  workspace's owners make up to 30, each a base, admin, member or guest,
  with any of its ten settings set otherwise, at
  `/api/workspaces/<id>/roles`. A member, an invitation and a directory
  group's place give one on its base, which stays the role older apps
  show and older nodes enforce. Someone holds the most of each setting
  their own role and their groups' roles give, and At most cuts every
  level they open. No one but an owner gives a role that may do more than
  theirs or changes their own, no change leaves a teamspace or a
  restricted page with no one at full access, and a role someone holds is
  not deleted. `/api/me` and `/api/v1/workspaces` give `customRoles`,
  the console's workspace routes list and give them, and the audit log
  records `role.created`, `role.changed` and `role.deleted`. The
  Features page turns the feature on only while every node runs this
  version
  ([ADR 0089](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0089-custom-roles-adjust-a-built-in-role-groups-are-granted-teamspaces-and-pages-and-a-workspace-may-share-only-within-its-domains.md))
  (#221, part 2).
- Calendars from CalDAV (ADR 0090, part 2): **Add a CalDAV account** in
  the Connections tab takes a server's address, a user name and an app
  password, checked before the account is kept, its password in the
  keychain. The Calendar plugin finds the account's calendars from its
  address, as CalDAV clients do, reads their events for the days it
  keeps, and then only what changed, by the server's sync tokens where it
  keeps them. A server that keeps its calendars at another host, as
  iCloud does, reaches it once you allow it, since your user name and
  password go there too. A block's `calendars` names an account or one
  of its calendars. The plugin API, now 0.1.2, gains
  `connections.allow`, which asks you for that (#223, part 2).
- Advanced permissions, third part: custom roles in the apps. The Members
  dialog lists the workspace's custom roles beside the built-in ones,
  each with its base, for members and invitations, and its owners make,
  change and delete them under Roles, in a form of the ten settings that
  turns off what takes full access once At most drops below it. The apps
  offer only what the account's roles may do, keeping the server's last
  word: a new teamspace, the private space, the members list,
  invitations, guests, share links, publishing, export, the workspace's
  AI switch and webhooks. A note in a space opened below edit access only
  reads. The console gives custom roles on its Workspaces page and maps a
  directory's group at one, and the guide has a page on roles (#221,
  part 3).
- Connections kept on the server, and the web app's calendar (ADR 0090,
  part 3). The Connections tab of the web app, and of the desktop app for
  a vault of a workspace, lists the connections kept with your account on
  its server, **On nether.example.org**, beside the desktop's own: ICS
  feeds and CalDAV accounts, which the server checks at the service
  before it keeps them, their secrets sealed with `NETHER_SECRET_KEY`.
  Nether's own plugins reach them through the server's relay, which adds
  the secret and sends the request on, to public addresses only unless
  `NETHER_INTEGRATIONS_PRIVATE` allows others, and logs nothing of it;
  `NETHER_INTEGRATIONS=off` keeps and relays nothing. So the Calendar
  shows in the web app too. The audit log records
  `integration.connected` and `integration.disconnected` (#223, part 3).
- Advanced permissions, fourth part: groups granted teamspaces and pages
  on the server. A workspace grants a teamspace or a shared page to a
  group at a level, as to a person: to its own groups, which roles that
  manage members make from its members and guests, and to a directory's
  groups placed in it or offered to it by an instance admin for access
  alone. A grant reaches the group's members in the workspace who may
  open the unit, restricted pages too, and keeps no unit managed. Changing
  a group's members takes full access to all it is granted; changes close
  the connections of those they reach, through core's `groupChanged`,
  which SCIM and the LDAP pull call too; and a mapping or offer removed
  takes the group's grants. The Features page says how many custom roles
  and groups' grants turning the feature off changes, and asks first
  (#221, part 4).
- Advanced permissions, fifth part: groups in the apps. The Share dialog
  and Spaces give a teamspace or a page to groups beside people, each
  with how many of its members are here, and mark a person a group reaches
  too. The Members dialog lists the workspace's groups, its own and a
  directory's placed or offered, and roles that manage members make,
  rename and delete its own and change their members. The console's
  Permissions page offers a directory's group to a workspace for access
  alone, and takes the offer back (#221, part 5).

- GitHub, and OAuth with the admin's own apps (ADR 0090, part 4). A link
  to a GitHub issue or pull request alone on its line previews as a card:
  its number and title, its repository, its state, author, labels and
  assignees, with **Copy into the note**. A `github` code block lists a
  repository's issues and pull requests, or a search, as a table of
  links, kept on the device for offline. On the desktop, a fine-grained
  personal access token connects GitHub or an Enterprise Server; on a
  server, the console's new Integrations page, in every build, or
  `NETHER_GITHUB_CLIENT_ID`, `NETHER_GITHUB_CLIENT_SECRET` and
  `NETHER_GITHUB_URL`, sets the organization's own GitHub app, and
  members **Connect with GitHub through** their server, which asks on a
  page of its own before it keeps anything, refreshes the token and
  revokes it when removed. The plugin API, now 0.1.3, gains link
  previews in plain fields, and Nether's own plugins keep links to their
  connections' hosts in what they draw (#223, part 4).
- Advanced permissions, sixth part: sharing within a workspace's domains,
  on the server. A workspace's owners set its email domains, and an
  instance admin may set them for every workspace or for one set apart,
  over theirs. While it has domains, an invitation names an address at
  them and is accepted only by one, a grant goes only to one, groups'
  places and grants reach only their members at them, and a share link
  opens only for someone signed in with a proved address at them, whose
  visit is theirs; links for anyone pause. Once the domains go, links for
  anyone open again, and a link made for them opens for any signed-in
  account, never anonymously. The server keeps when it saw an
  address proved: by an email code, a provider, a directory or an
  invitation that named it. Owners remove those outside in one step.
  `/api/me` gives each workspace's `sharingDomains`, and the audit log
  records `sharing.domains_changed` and the refusals (#221, part 6).
- Google Calendar and Google Drive (ADR 0090, part 5). The Calendar
  plugin reads Google Calendar through Google's CalDAV, as any CalDAV
  account, and a new Google Drive plugin, off by default, previews links
  to Docs, Sheets and Drive files with their name, kind, owner and when
  they changed. Its **Copy into the note** puts a Doc there as Markdown,
  a Sheet's first sheet as a table, or another file of up to 20 MB into
  the vault's attachments folder, embedded, each under the link. On the
  desktop, a person's own Google client of the Desktop type connects by
  loopback with PKCE, and the app refreshes its token itself; on a
  server, the console's Integrations page, or `NETHER_GOOGLE_CLIENT_ID`
  and `NETHER_GOOGLE_CLIENT_SECRET`, sets the organization's Google app,
  which connects each service with its own consent and scope. The
  plugin API, now 0.1.4, gains `vault.writeFile` (#223, part 5).
- Slack clips (ADR 0090, part 6). A new Slack plugin, off by default,
  previews links to Slack messages with their author, channel, time,
  replies and the start of their text, and its **Clip into the note** and
  **Clip the thread** put the message, or its whole thread, in the link's
  place as a quote callout, Slack's marks and mentions as Markdown. On the
  desktop, the user token of a person's own Slack app connects a
  workspace; on a server, the console's Integrations page, or
  `NETHER_SLACK_CLIENT_ID` and `NETHER_SLACK_CLIENT_SECRET`, sets the
  organization's Slack app, which asks for user scopes alone, with PKCE,
  refreshes a rotating token and revokes it when removed (#223, part 6).
- Advanced permissions, seventh part: sharing domains in the apps. A
  workspace's owners set its domains under **Sharing** in **Workspace
  members**, which lists those outside them, marks them in the members
  list, and has **Remove those outside**; an instance admin's setting is
  shown there instead. The Members and Share dialogs refuse an invitation,
  access or a guest outside the domains before sending it, and the Share
  dialog lists links **Only for people signed in** and links for anyone
  paused. A link for the domains asks the web app's visitor to sign in,
  then opens as their account's visit, with no name asked. The console's
  new **Sharing domains** page sets them for every workspace and sets
  workspaces apart. A link refused for the domains says why by a
  `reason`, which the link page tells in its own words, and
  `/api/admin/sharing` lists the workspaces to set apart (#221, part 7).
- Slack notifications (ADR 0090, part 7). A webhook may send Slack's
  format, a line of text that Slack's and Mattermost's incoming webhooks
  post, as "Launch plan was changed, in Projects, in Acme", with a note's
  title and folder and never its text, unsigned, its address listed
  without its last part. A webhook may tell of one folder's notes alone.
  In the Webhooks dialog, **Add to Slack** makes one for a channel picked
  at Slack, through the organization's Slack app, after a question on the
  server's page. This finishes the integrations (#223, part 7).

### Changed

- CI and releases try a download from another server again before a job
  fails: apt up to five times, Gradle up to six, waiting longer each time,
  and the kubeconform download with curl's retries. The Android job keeps
  Gradle's downloads between runs, so most fetch nothing from Maven
  Central. A missing file still fails at once (#281).
- CI checks Phase 5's gate on every change: the server's image runs with
  PostgreSQL, Valkey and Keycloak on a network with no route out, single
  sign-on and audit logs turned on by its settings alone, and no license
  key. Someone at Keycloak's domain signs in through it, and the audit log
  records the sign-in (`deploy/docker/gate.mjs`, #312).

### Removed

- The roadmap, the requirements, the phase reports and the decision records
  are gone from the repository, and the Roadmap page from the guide: Nether
  is built, and what it does is in the guide. The
  [architecture](docs/architecture.md) keeps the principles, and the
  changelog's links to decision records point at the last commit that has
  them (#319).

### Fixed

- A feature turned on in the console is on at once. Before, the server
  could take it as still off for up to 5 seconds, when it read the switch
  as the change was being kept: audit logs then left out what happened in
  those seconds, and turning the feature off again then recorded nothing
  (#296).
- On Android, a share that comes in while another share's sheet closes
  gets its own sheet on the screen. Before, the app went back to the app
  that shared as the first sheet ended, and left the second sheet behind
  it. Now it goes back only after the last sheet (#286).
- In a comment, keys typed right after a person is picked to mention stay
  in the order typed. Before, the caret moved after the name a frame
  later, so on a busy machine the first letters typed could end up after
  the rest (#289).
- On the desktop, a large vault notices another app's edits from the start.
  Before, the watch first opened every file to know it, which on Windows
  left a vault of 50,000 notes unwatched for minutes. Now a vault that
  cannot be followed file by file within a second is followed by its
  folders, and a note another app writes is in the index in about 230 ms
  (#310).

## [0.2.1] - 2026-11-29

### Added

- Nether for Windows 11 on Arm and for Arm64 Linux:
  `nether-<version>-windows-arm64-setup.exe` and
  `nether-<version>-linux-arm64.deb`. Both update themselves like the x64
  builds, from `update-windows-arm64.json` and `update-linux-arm64.json`,
  and `install.sh` installs the Arm64 build on an Arm64 machine. CI builds
  both on every change, checks that each build's programs are of its
  architecture, and installs each Debian package with apt on a runner of
  its architecture. Publishing checks that each update manifest is of the
  release's version and names only files of the release (#262).
- A portable zip for Windows, x64 and Arm64:
  `nether-<version>-windows-<arch>-portable.zip`, one Nether folder with
  the files the setup installs, to unpack anywhere. It updates itself when
  its folder can be written. CI and each release install every Windows
  setup silently on a runner of its architecture, check its files, its
  Start menu shortcut and its entry in Settings with the version, check
  that the portable zip holds the same files, and uninstall it again
  (#263).
- An rpm for Fedora, openSUSE and other RPM systems, and the AppImage for
  Arm64 too: `nether-<version>-linux-<arch>.rpm` and
  `nether-<version>-linux-<arch>.AppImage`, for x64 and Arm64. The rpm
  installs the Debian package's files and requires GTK 3 and WebKitGTK
  4.1 by their libraries' names. CI and each release make both on a
  runner of each architecture, with nfpm, appimagetool and the AppImage
  runtime pinned by SHA-256, and check them there: dnf installs the rpm in
  a Fedora container, apt installs the Debian package, each resolving all
  they need, and the AppImage unpacks with the app of its architecture
  (#264).
- The Flatpak for Arm64 too: `nether-<version>-linux-<arch>.flatpak`, for
  x64 and Arm64. Each packs the release's Linux archive of its
  architecture, on the GNOME 51 runtime in place of GNOME 48. CI and each
  release build both on a runner of each architecture, validate the app's
  metadata, and install each bundle there, checking its permissions,
  files and architecture. A release whose Flatpak job fails goes out
  without that Flatpak, and the job can run again later to add it (#265).
- One-line installers for every desktop system. On Windows,
  `irm https://github.com/fzn0x/nether/releases/latest/download/install.ps1 | iex`
  runs the setup for the machine, x64 or Arm64, silently, after closing a
  running Nether. On Linux and macOS, `install.sh` installs Nether for the
  user: on Linux where the earlier install script did, and on macOS into
  Applications. Both check what they download against the release's
  `SHA256SUMS`, take a version, a folder or address to install from, and
  an uninstall option, and install the release they came with. Each
  release installs and uninstalls them on x64 and Arm64 Linux, macOS, and
  x64 and Arm64 Windows, in Windows PowerShell 5.1 and PowerShell 7 (#266).
- Homebrew and Scoop: `brew install --cask fzn0x/tap/nether` installs the
  macOS app, and `scoop install fzn0x/nether`, after
  `scoop bucket add fzn0x https://github.com/fzn0x/scoop-bucket`, the
  Windows app for x64 or Arm64. Each release writes the cask and the
  manifest with the SHA-256 of its downloads and puts them in the tap and
  the bucket. Nether installed either way updates itself, and `brew
  upgrade` and `scoop update` update it too (#267).

### Changed

- The release's downloads are named `nether-<version>-<os>-<arch>[-kind].<ext>`:
  `nether-<version>-windows-amd64-setup.exe`,
  `nether-<version>-macos-universal.dmg`, and
  `nether-<version>-linux-amd64.deb`, `.AppImage` and `.flatpak`. The files
  installed apps update from keep their names, so they update as before.
  Publishing checks the exact list of the release's files, and stops on one
  missing, on one it does not know, or on a download the notes do not name
  (#261).
- The release page shows each paragraph and bullet of its notes on one
  line, where it broke them at the changelog's line ends, and ends with a
  Full Changelog link to the changes since the release before. A dry run
  keeps the notes and `SHA256SUMS` to read (#268).

### Fixed

- A file changed on two devices at nearly the same time keeps both
  versions. A device that finds the file listed anew while it sent its own
  no longer lists its own over it: its version moves beside the other, as
  it does after a time offline (#272).

## [0.2.0] - 2026-11-18

### Added

- Each release has the Android app, `nether-<version>-android.apk`, signed
  with the project's key from the repository's secrets, so it installs
  over the last release's with no store. The app's version and its code
  come from `apps/mobile/package.json`, which the release check holds to
  the tag (#238).
- The iOS app builds for your own phone with a free Apple ID: its bundle
  IDs and App Group come from one setting, `NETHER_BUNDLE_ID` in
  `apps/mobile/ios/nether.xcconfig`, which a git-ignored
  `nether.local.xcconfig` overrides, and the install guide walks through
  it (#238).
- The admin console lists the server's nodes, each with its name, version
  and start, in every build. A node writes its heartbeat every half a
  minute; its name is `NETHER_NODE_NAME`, or its machine's. A node without
  high availability that sees another for over two minutes says so in its
  log. Stores merge with what another node stored since, so two nodes, or
  an old and a new pod during a restart, never drop each other's edits;
  making a note through the API locks the workspace on every node; and
  hourly work runs on one node at a time. A change to someone's access
  closes their sync and relay connections on every node, through the
  cluster bus; a node whose bus comes back after it was lost closes every
  socket it has, spread over five seconds. `NETHER_SETUP_CODE` sets the
  first-run setup code, so every node takes the same one. `/health/ready`
  says whether a node takes work, and `/health` no longer fails while the
  database is away. On SIGTERM a node drains for `NETHER_DRAIN_SECONDS`,
  then closes its sockets with 1012 and stores its open documents.
  Migrations expand, and contract a release later: a server runs on a
  database a newer release migrated unless a step since needs a newer
  server. `node dist/admin.js migrate` migrates without starting the server.
  `NETHER_ENTERPRISE_HA=on`, which the environment alone sets, makes a node
  one of several: open documents and who is in them are shared through
  Valkey, the API reads other nodes' open copies, and a node stops at
  startup unless it has Valkey, attachments every node reads
  (`NETHER_STORAGE_SHARED` for a shared volume) and a setup code. While a
  node drains, each answer closes its connection, so clients move to the
  nodes that stay. The Helm chart, `oci://ghcr.io/fzn0x/charts/nether`,
  runs the server on Kubernetes, one node or several, with a migration
  Job before each upgrade, probes, rolling updates one node at a time, a
  disruption budget, an optional autoscaler, an Ingress or Gateway API
  route, and a bundled PostgreSQL and Valkey to try it; new guides cover
  Kubernetes, high availability with a failover runbook, and upgrades
  ([ADR 0082](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0082-several-nodes-share-sync-through-valkey-take-their-order-from-postgresql-and-roll-out-one-at-a-time.md)).
- Publishing: a page with its subpages, or the folder it is in, published
  from its Share dialog as a site anyone opens at the server's
  `/p/<name>/`, with no account. The server draws each page from its note
  as it is now, as HTML with no script, under a policy that runs nothing;
  a site shows the notes its publisher has full access to, leaves out
  those with `publish: false`, links only between its own pages and
  serves the images they show by hash. Unpublishing takes it down at once;
  a workspace's owners and admins turn publishing off, and an encrypted
  workspace publishes nothing
  ([ADR 0076](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0076-a-published-site-is-a-note-or-a-folder-drawn-by-the-server-as-it-is-now-linking-only-to-its-own-pages.md)).
  A site opens on a custom domain too, claimed in the dialog and proven by
  a TXT record at `_nether-site.<domain>`; the server answers that
  domain's requests with the site alone, and
  `GET /api/sites/domain` tells Caddy's on-demand TLS which domains to get
  certificates for. Each page has its description, canonical address and
  Open Graph card, each site its `sitemap.xml` and, on its domain,
  `robots.txt`, and `noindex: true` or the site's switch asks search
  engines to leave pages out
  ([ADR 0077](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0077-a-site-holds-a-custom-domain-its-dns-proves-and-tells-search-engines-what-each-page-is.md)).
- The plugin API's first part, `@nether/plugin-api`, under the MIT
  license: a plugin's manifest, `definePlugin`, and the messages between a
  plugin and the app, within the page or through a port. Commands a
  manifest declares show in the menus, the palette and the shortcuts
  before the plugin's code runs, and its code loads when one is first
  chosen; the menu bar's Plugins menu holds those that name no other. Only
  built-in plugins run until the sandbox does
  ([ADR 0055](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0055-plugins-declare-what-they-add-and-reach-the-app-only-by-messages.md)).
- A guide to writing plugins.
- Plugins can draw the code blocks of a language their manifest declares,
  as HTML: below the code in a note, and in its place in an exported
  page. A plugin's code loads with the first block it draws.
- Plugins can add blocks of their own, `plugin-id/type`, which their view
  shows in a note and changes as an edit of it, and entries in the slash
  menu, for their blocks and for code blocks in their languages.
- Plugins can add panels, as tabs in the sidebar and as sections beside a
  note, which the app names and their view fills; a folded one mounts
  only when opened.
- One settings dialog with tabs: Templates, Appearance, Keyboard
  shortcuts, Plugins, then a tab for each plugin with settings. The
  Plugins tab turns built-in plugins on and off for the vault, kept in
  `.nether/plugins.json`, and a plugin's settings are fields the app
  draws, kept in `.nether/plugins/<id>/data.json`. A Plugins command opens
  its tab.
- The Backlinks plugin can leave out the text around each link.
- Plugins can add views that fill a pane: of files by their extension,
  opened in a tab as notes are, or of their own, opened by a command. A
  file no plugin opens says so in its tab.
- Plugins can add database layouts, named `plugin-id/layout` in a
  database's schema with options of their own, which the Obsidian base
  shows as a table
  ([ADR 0056](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0056-a-plugins-database-layout-is-named-for-it-and-a-base-shows-it-as-a-table.md)).
  A view whose layout no plugin here shows keeps it, and shows its rows
  as a table.
- Plugins can add property types, `plugin-id/type`, each stored as one of
  the app's types and written with it, in `.nether/properties.json` and in
  a database's schema; their view shows a value in a note's properties
  and a database's table
  ([ADR 0057](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0057-a-plugins-property-type-stores-as-one-of-the-apps-which-shows-without-it.md)).
  Without its plugin, a value shows and edits as what it stores as.
- The plugin API, Phase 4's second item, is done: commands, code blocks,
  blocks and slash entries, panels, settings, views, database layouts and
  property types, with Nether's own Mermaid diagrams, query blocks, tags,
  assigned tasks, outline, backlinks, canvas, graph and layouts built on it.
- Plugins from a vault's `.nether/plugins` folder run, each in a worker
  inside a sandboxed frame, apart from the app
  ([ADR 0058](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0058-a-plugin-from-a-vault-runs-in-a-sandboxed-frame-with-what-this-device-approved.md)).
  A manifest asks for `network`, `vault:read` or `vault:write`. The
  Plugins tab lists them under From this vault, with what each asks for
  or why it cannot run; turning one on approves its code on this device,
  and one whose code changes stays off until approved again. What they
  draw is cleaned of scripts, handlers, styles and, without the network,
  addresses outside the page. In the web app they start while the server
  answers.
- Plugins from a vault add blocks, panels, views, database layouts and
  property types too. Their views draw in a DOM of their worker's own,
  which the app copies into each view's box, cleaned of what could load
  from elsewhere or leave the box, and the events they listen for go back
  to them
  ([ADR 0063](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0063-a-vault-plugins-views-draw-in-its-worker-and-the-page-shows-them-cleaned.md)).
- Plugins reach the vault through `context.vault`, as far as their
  manifest asks: with `vault:read`, its notes, their Markdown as it is
  now, its other files and the notes that change; with `vault:write`,
  notes written through their documents, as source mode's text is, and
  moved to the trash as the app moves them, with a notice to put them
  back. No plugin reaches a hidden folder, as `.nether` or `.obsidian`.
  The plugin sandbox, Phase 4's third item, is done
  ([ADR 0064](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0064-a-plugin-reads-and-writes-notes-through-the-app-as-far-as-it-asked.md)).
- The plugin and theme directory: Browse the directory, in the Plugins
  and Appearance tabs, reads `registry/index.json` from Nether's
  repository when asked, and installs a plugin or a theme from the commit
  and hashes its entry names. A plugin installs off, until this device
  approves it; a theme that would load from an address is refused. The
  web app's policy lets it reach `raw.githubusercontent.com`
  ([ADR 0065](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0065-the-directory-is-an-index-in-the-repository-of-files-pinned-by-commit-and-hash.md)).
- The server's REST API, first part: personal access tokens, read or
  write, for one workspace or all, with an expiry, made with the
  account's password, shown once, kept as hashes and revoked with a
  session; and `/api/v1`, which reads the workspaces a token reaches,
  their notes as the Markdown a vault has, their databases and rows, and
  search, by the permissions sync uses
  ([ADR 0059](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0059-the-public-api-takes-tokens-that-act-as-their-account-and-gives-notes-as-markdown.md)).
  Encrypted workspaces' notes are not served. The guide has an API
  reference. Server search now also finds the tags typed in a note's
  text in the app.
- The REST API writes: it makes notes at a path, in the space or page the
  path falls in, replaces a note's Markdown, sent as JSON or as the file,
  deletes notes to every device's trash, and adds rows to databases. Each
  write goes through the note's document, so someone with it open sees
  it change and every device syncs it; blocks that stay keep their IDs.
  Reading a note gives an `ETag`, and `If-Match` keeps a change from
  overwriting what others typed since. A write takes a write token and
  edit access where the note is.
- PDFs open in a tab, drawn by pdf.js in a built-in plugin's view, and
  show in the sidebar beside notes
  ([ADR 0061](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0061-pdfs-show-through-pdf-js-and-a-highlight-is-a-callout-that-links-to-its-passage.md)).
  Words selected, or found with Find from the keyboard, become highlights:
  callouts in a note beside the PDF, each linking to its passage as
  Obsidian's Copy link to selection does, with a comment written in it.
  The list beside the pages shows, comments on, links to and removes
  them. A link to a page, a passage or a highlight opens the PDF there,
  and a link to a file a view opens no longer makes a note of its name.
- Webhooks, which a workspace's owners and admins make through the API:
  each tells another service when a note is made, changed or deleted, a
  burst of changes as one event, with the note's ID and path, never its
  text, and only of notes its maker can open. Events are signed as
  Standard Webhooks has them, tried again over two days, and a webhook
  failing for three days is turned off and its maker emailed. They reach
  public addresses only, checked each time they are sent, unless the
  admin allows others with `NETHER_WEBHOOK_PRIVATE`
  ([ADR 0060](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0060-webhooks-tell-of-notes-made-changed-and-removed-signed-and-sent-to-public-addresses.md)).
  A note made through the API at a path an app had just taken leaves
  nothing behind.
- A PDF shows every other note's link to one of its passages, as
  Obsidian's Copy as quote and PDF++ write them, marked on its page and
  listed under Linked from notes
  ([ADR 0062](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0062-every-link-to-a-passage-shows-on-the-pdf-in-pdf-plus-plus-colors.md)).
  Highlights and links take PDF++'s colors, `&color=` in the link: new
  highlights in yellow, red, blue or purple, and each recolored from the
  list. The PDF's own outline shows beside its pages, its links to its
  pages and to the web work, and Back returns from where one was followed.
- Share links, first part: a page shared on its own gets links that open
  it, with its subpages and their images, to anyone who has one, in the
  web app, to read, with no account. A link can expire and have a
  password; those with full access make, copy and revoke them in the
  Share dialog, and revoking one ends what it opened
  ([ADR 0071](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0071-a-share-link-opens-one-shared-page-to-anyone-with-it-through-the-web-app.md)).
- Share links to comment and to edit, which completes them. A visitor
  who writes gives a name first, kept in their browser: their comments
  carry it, marked as by a link, and an edit link's visitor's caret
  shows it to the others. The page is live for both. A comment link
  writes only the page's comments; an edit link writes its notes' text
  and comments, never which pages there are.
- API tokens and webhooks in the app, which completes the REST API: API
  tokens on a server, under each account in Servers and signing in and in
  the Sync menu, list, make with the password again, show once to copy,
  and revoke an account's tokens; Workspace webhooks, in the Sync menu,
  add, edit, turn off and on, give a new secret, test and remove a
  workspace's webhooks, with their recent events. Webhooks also refuse
  IPv4-translated addresses as not public.
- AI from a provider you bring, first part: `@nether/ai`, streamed chat
  and embeddings from any OpenAI-compatible endpoint (OpenAI, Ollama,
  vLLM, LM Studio) or Anthropic's Messages API, over fetch, with no
  vendor's SDK. The desktop app's settings have an AI tab, where
  providers are set up, each key kept in the system's keychain, and where
  a vault uses the default, one of its own, or none; an end-to-end
  encrypted workspace's vault uses none until one is chosen for it. A
  workspace's owners and admins turn AI off for it, which the app asks
  before each request. Until a vault has a provider, nothing of AI shows.
  Writing assist, Ctrl or Cmd and J, rewrites, fixes the grammar of,
  summarizes, translates or continues the selection, beside the note,
  naming where the text goes first; the reply streams into a preview and
  goes into the note as one edit that one undo takes out
  ([ADR 0068](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0068-ai-comes-from-the-users-own-provider-reached-from-their-device.md),
  [ADR 0069](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0069-writing-assist-streams-into-a-preview-and-goes-in-as-one-edit.md)).
- PDFs embedded in notes are drawn by pdf.js in the note, on every system,
  once they come near the screen and not before
  ([ADR 0067](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0067-pdf-embeds-draw-with-pdf-js-when-on-screen-and-an-area-is-pdf-plus-plus-rect.md)):
  the whole PDF in a box, at `#page=` and `#height=`, with Open to its
  tab; a passage or PDF++'s `&rect=` box alone; and above a highlight's
  embed, its passage. An area of a page is highlighted by a drag or from
  the keyboard, written as PDF++'s `&rect=`. Every view and embed of a PDF
  shares one loaded copy.
- The web clipper, `apps/clipper`, a Manifest V3 extension for Chrome and
  Firefox: its button saves the selection, or the whole page as a reader
  view shows it, as Markdown the importer would write, to edit before it
  goes; as a new note with its `source`, `clipped` and `author`, added to
  a note found by search, read again if it changed meanwhile, or as a
  database row. It signs in with a write token, kept in the browser's own
  storage, and reaches the person's server alone
  ([ADR 0066](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0066-the-web-clipper-is-a-manifest-v3-extension-that-sends-clips-to-the-users-own-server-alone.md)).
  Each release attaches it, free and with no store: a ZIP for Chrome,
  Edge and Brave, and for Firefox a ZIP and an `.xpi`; the guide installs
  it from them. Firefox's manifest declares the page content and the API
  token it sends.
- Buttons in notes, as `meta-bind-button` code blocks in the syntax of
  Obsidian's Meta Bind plugin, drawn below their code by the built-in
  Buttons plugin, with a Button entry in the slash menu
  ([ADR 0072](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0072-buttons-are-meta-bind-button-blocks-and-triggers-are-schema-rules-run-where-the-change-is-made.md)).
  A button's actions run in order: a command of the app or a plugin by
  its ID, a new note from a template or blank, a property of its note or
  another, a link opened, a wait. One that fails stops the rest and says
  why, and a button that would run JavaScript, ask for input or change
  the note's text says so and runs nothing. A button that runs commands
  asks first, naming them: once on each device for the button as it is,
  and each time for a command a vault's plugin adds.
- AI in the web app, through its server: the server keeps providers, each
  account's own and those its admins set for everyone, with each key
  sealed by the admin's `NETHER_SECRET_KEY` and never given back. The web
  app's requests go to the server's relay, which sends only a provider's
  chat and embedding calls, with its model and key, and streams the answer
  back; it refuses an end-to-end encrypted workspace and one whose owners
  turned AI off. An account's own provider is reached at public addresses
  only; the admin's may reach the server's own network where
  `NETHER_AI_PRIVATE` allows. `NETHER_AI` is `on`, `admin` or `off`. The
  web app's settings have the AI tab, and writing assist names the server
  the text goes through
  ([ADR 0070](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0070-the-web-apps-ai-goes-through-its-server-which-seals-the-keys-and-reaches-only-what-it-may.md)).
- Search by meaning, in the desktop app: turned on for a vault in the AI
  tab, with an OpenAI-compatible provider and its embedding model, it
  sends the vault's notes to the model a passage at a time, the text under
  each heading, and keeps the vectors in the vault's index on this
  computer, a byte a number. The search panel then searches **By
  meaning** on Enter, each note found by its closest passage, which opens
  at its heading; filters work as by words. Only changed passages are sent
  again, and nothing of it is in memory until a search runs
  ([ADR 0074](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0074-search-by-meaning-keeps-passages-vectors-on-the-device-and-loads-them-only-to-search.md)).
- Asking your notes: the sidebar's Ask tab, while the vault has an AI
  provider, answers a question from passages of the notes the vault's own
  search finds by its words, one search a word, fused by rank, with search
  by meaning's ranking added once it is on. At most eight passages go, with
  the question and the three turns before it; the tab says where first, and
  lists what was read after. Each citation, `[2]`, links to its passage and
  opens the note there; one that names no passage sent shows unverified.
  Words no note has send nothing. The conversation saves as a note, its
  citations links by heading. It runs through the server's relay in the
  web app, and on the desktop alone for an encrypted workspace
  ([ADR 0075](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0075-asking-your-notes-answers-from-passages-the-vaults-search-finds-each-citation-checked.md)).
- Building with AI, in the File menu while the vault has an AI provider:
  a database, with sample rows only if asked, a template, or a project
  plan, a folder of notes with a database of its tasks, from a
  description. The model answers in JSON, read against the app's own
  types: a database's schema as core checks it, and each row's values. A
  reply that does not read is refused, saying why. What reads is an import
  plan: the dialog lists every note it would make, at a name the vault
  does not have, numbered as imports number them, lets the name change
  and rows and notes be left out, and writes nothing until Make it
  ([ADR 0078](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0078-building-with-ai-reads-a-checked-json-reply-into-an-import-plan-the-user-previews.md)).
- Database triggers: rules in a database's schema, under `triggers`, that
  set a row's properties when one of them becomes a value, as "when
  Status becomes Done, set Completed to `{{date}}`", added and removed in
  the database's Triggers panel. A rule runs when the app changes the
  property into its value on this device: in a cell, by a card moved on a
  board, in a row made in a column or on a day, in the row's properties,
  or by a button. It does not run for changes that arrive by sync, from
  another app or through the REST API, and what it sets runs no rule. A
  rule that names a property the database no longer has does not run, and
  never hides the database; the panel shows it as not running, with why,
  and it stays in the file until removed. The
  Buttons plugin is now Buttons and triggers, and runs them
  ([ADR 0072](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0072-buttons-are-meta-bind-button-blocks-and-triggers-are-schema-rules-run-where-the-change-is-made.md)).
- The enterprise switch and the admin console, first part: every image
  has every enterprise feature, each off until an instance admin turns it
  on in the admin console at `/admin`, or `NETHER_ENTERPRISE_<FEATURE>`
  pins it on or off. A switch takes effect at once, on every node within
  a few seconds. The console's Features page lists each feature and why it
  is set as it is; with its own pages on, it shows the server's usage:
  accounts, those active in the last 30 days, workspaces, notes and
  attachments. An instance admin opens it from Servers and signing in
  ([ADR 0079](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0079-enterprise-features-are-in-every-image-off-and-switched-in-the-console-or-pinned-by-the-environment.md)).
- The admin console's Workspaces page: every workspace on the server, 50
  a page, found by its name or by a member's name or email, each with its
  owners, members, notes the server can read, size and last change. A
  workspace opens to its members, and an instance admin sets a member's
  role there, so a workspace whose owners are gone gets a new one; it keeps
  at least one owner, and the member's apps connect again at the new role
  ([ADR 0083](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0083-the-console-lists-every-workspace-and-an-instance-admin-may-set-its-members-roles.md)).
- The admin console's Security page: how many days a session lasts
  unused and at most, how many sign-in tries an account and an address
  get, and whether a code by email signs in, each set in the console or
  pinned by its variable, such as `NETHER_SESSION_IDLE_DAYS`. The lengths
  apply to every session at once, and the page lists the ways the server
  signs people in now
  ([ADR 0084](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0084-the-consoles-security-page-sets-session-lengths-sign-in-limits-and-email-codes-unless-the-environment-does.md)).
- Single sign-on, first part: the admin console's Single sign-on page,
  while the feature is on, adds SAML 2.0 providers, from their metadata's
  address or pasted, and OpenID Connect providers, from their issuer and
  client, each trusted for the email domains it is given, and shows what
  to give each. The apps offer each by name. SAML answers are checked by
  `@node-saml/node-saml`: only for a request the server made, once, the
  assertion signed and meant for this provider's address, encrypted to
  Nether's own certificate when the provider is told to. A first sign-in
  at a provider's domains makes an account, or links one by its address;
  elsewhere only an OpenID Connect provider's verified address links.
  `NETHER_SSO_PRIVATE` lets providers be on the server's own network. CI
  signs in through Keycloak, by SAML and by OpenID Connect
  ([ADR 0080](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0080-single-sign-on-binds-saml-and-oidc-providers-to-email-domains-and-enforcement-refuses-other-ways-in.md)).
- Single sign-on, second part: a provider can be required at its domains,
  or of everyone, with instance admins exempt unless the console covers
  them too. An account it covers signs in through its provider alone: a
  password, a code, joining with a password, setting one and another
  domain's provider are refused, telling nothing of accounts, and its
  sessions and tokens that began another way end as the console saves,
  and at their next request. Each session and token keeps how it began.
  The apps ask for the address first and go straight to its provider.
  `NETHER_SSO_ENFORCE=off` is the way back in when a provider breaks.
  Okta's and Entra ID's answers are tested as they send them, and CI
  requires Keycloak at its domain
  ([ADR 0080](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0080-single-sign-on-binds-saml-and-oidc-providers-to-email-domains-and-enforcement-refuses-other-ways-in.md)).
- AI locked to approved endpoints, the `policies` feature's first part: an
  instance admin lists the addresses AI may go to, in the console's AI
  endpoints section or with `NETHER_AI_ENDPOINTS`, and for every workspace
  on the server the desktop and web apps then use only a provider at one
  of them, or under one, for writing assist, asking the notes, building
  with AI and search by meaning. The AI tab shows the approved addresses
  and marks a provider elsewhere; the server refuses to keep or relay to
  one
  ([ADR 0086](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0086-ai-is-locked-to-the-endpoints-an-instance-admin-approves-in-the-apps-and-the-relay.md)).
- Audit logs, first part: with the `audit` feature on, every sign-in and
  its failures, permission change, share, export and deletion is recorded
  with who, what, where, when and from which address, in the same
  transaction as the change, as the next event of an append-only log
  chained by hashes under a key from `NETHER_SECRET_KEY`. The admin console
  finds events by email, kind, workspace, outcome and time, keeps them 365
  days or as long as an admin says, or `NETHER_AUDIT_RETENTION_DAYS`, and
  checks the chain. The REST API's reads of notes, rows and search are
  recorded one event per request. The server's routes tell of their events
  through a hook enterprise modules listen to, so core never depends on
  `enterprise/`
  ([ADR 0081](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0081-audit-events-come-from-a-hook-the-server-emits-kept-in-a-chained-append-only-log-and-sent-to-a-siem.md)).
  Then the log goes to a SIEM: under the Audit log page's Sending to a
  SIEM, an instance admin adds up to five destinations, each syslog over
  TLS as RFC 5424 and RFC 5425 have it, its server checked against the
  system's authorities, a given one or a pinned SHA-256 fingerprint, with
  a client certificate from files for mutual TLS; or a webhook signed as
  Standard Webhooks has it, its `whsec_` secret shown once and sealed
  under `NETHER_SECRET_KEY`. `NETHER_AUDIT_SYSLOG` and
  `NETHER_AUDIT_WEBHOOK` pin one of each. Each destination takes every
  event in order from its own place in the log, one node sending to it at
  a time. One that fails waits from 30 seconds up to 15 minutes and is
  tried again from where it stopped, never turned off, and the console
  shows its last delivery, the events waiting and its last error. Events
  the purge takes before a destination got them are recorded as
  `audit.export_gap`. The desktop and web apps tell the server of each
  export from a vault linked to a workspace, recorded as `export.made`
  with its scope, format and count of notes, never their text. The
  console's changes to the security settings, single sign-on's providers
  and requirement, and the approved AI endpoints are recorded, each from
  and to, and the Audit log page names every action, its code beside it.
- Data policies for public sharing and export, on the server: in the
  console's Data policies section, an instance admin sets for every
  workspace, or for one set apart, whether share links open at any level,
  only view, or not at all, whether its published sites are served, and
  whether the public API gives its notes' text, rows and search passages.
  A change closes the visits it stops, and `/api/me` tells the apps each
  workspace's `export`
  ([ADR 0088](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0088-data-policies-set-a-workspaces-retention-legal-hold-public-sharing-and-export-over-its-owners.md)).
  The desktop and web apps keep to it: with export off, the Export dialog
  and a database's CSV export say the server's policy keeps the
  workspace's notes, asking the server as an export starts and holding to
  its last answer offline, and the Share dialog offers only what links and
  publishing may do, saying why. Retention and legal hold on the server:
  each workspace's history is kept for its policy's days, nothing of a
  workspace on legal hold is purged, the audit log purges nothing while
  any workspace is on hold, `/api/me` gives the apps each workspace's
  trash days and hold, and each change of a policy is in the audit log.
  The apps keep their trash to it: a vault linked to a workspace keeps its
  trash for the policy's days, and on legal hold deletes nothing for good
  and offers no Delete for good or Empty trash, saying why. The trash and
  the vault's own history are purged half a minute after a vault opens,
  not as it opens, once the app has asked the server.
- The page laid out for phones, the mobile apps' first part, in the web
  app first: below 40rem, one note shows under a bar with the drawer's
  button, its title, the quick switcher and the palette; the sidebar is a
  drawer over the note, which closes as a note opens; menus and dialogs
  are sheets along the bottom, above the on-screen keyboard; and while
  writing, a bar over the keyboard inserts blocks and links, formats,
  makes and indents lists, moves, duplicates and deletes the block, and
  undoes. On a coarse pointer every control is at least 48 by 48 pixels,
  and a property's handle opens a menu that moves it up or down, with no
  drag. The phone's parts load only at a phone's width
  ([ADR 0087](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0087-the-mobile-apps-run-the-shared-page-in-capacitor-with-each-vaults-files-and-index-on-the-phone.md)).
  Then the Android app, `apps/mobile`: the page in Capacitor 8, with
  vaults of the phone's own, each a folder of Markdown files in the app's
  storage with its ID in `.nether/vault.json` as the desktop app keeps it,
  and its index in SQLite through `@capacitor-community/sqlite`, in WAL
  mode with full syncs. The app's own plugin writes a note in one step,
  to a temporary file synced to the disk and renamed over it, after
  checking it is still what the page read; `DeviceFiles` in
  `packages/storage` does the rest. Every open note is saved as the app
  leaves the screen, and the vault looks again as it comes back. It works
  with no account; signing in, sync and exports come in later parts. CI
  builds the debug APK, tests the plugin on the JVM, checks every library
  the app ships against ADR 0001's licenses, and runs the app on an
  Android 15 emulator, ending it mid-edit. Then the iOS app, for iOS 16.4
  and later: the same vaults, each a folder in the app's Documents, which
  the Files app shows under On My iPhone, Nether, through the plugin in
  Swift, `apps/mobile/plugin`, whose core is plain Foundation with the
  Java's tests, and which syncs a note to the disk itself with
  `F_FULLFSYNC` before its rename. CI on macOS, only for changes to the app
  or its page, builds it for the simulator, signed to run locally with no
  account, checks each Swift package it ships against ADR 0001's licenses
  by `Package.resolved`, runs the plugin's tests on the simulator, and
  starts the app there with a vault, its note found in the index. Then
  signing in and sync, on both: requests to a server go natively, through
  `CapacitorHttp`, read back as a `Response`; each session's token and the
  account's private key are kept by `@aparajita/capacitor-secure-storage`,
  in the iOS Keychain on this device only, and on Android sealed under a
  key from the Keystore, which the app's backup rules leave out; and the
  servers signed in to are listed beside the vaults. A provider's sign-in,
  and single sign-on's, opens in iOS's sign-in sheet or an Android Custom
  Tab and comes back to the app's own scheme,
  `io.github.fzn0x.nether:/sign-in/provider`, which the server accepts at
  that path only. The first screen lists the workspaces of each account
  signed in to, each opened as a new vault on the phone linked to it. Sync
  runs while the app is on screen: leaving, it saves every open note and
  sends what is pending; coming back, or back online, it starts again at
  once. Release builds speak only HTTPS. Webhooks and access tokens stay on
  the desktop and the web. The emulator's smoke test signs in to a server
  on CI's host and syncs a note each way. Then quick capture and the share
  sheet, which completes the apps: the icon's four shortcuts, through
  `@capawesome/capacitor-app-shortcuts`, Android's app shortcuts and iOS's
  Home Screen quick actions, Capture opening the capture sheet at once,
  before the vault, and New note, Today's note and Search opening the last
  vault at those; text, links, images and files shared from other apps,
  through Android's intent filters, whose files the plugin's `NetherInbox`
  copies into the app's cache, and an iOS share extension of Nether's own,
  a native sheet that keeps each capture in the App Group's inbox, which
  the app files as it opens or comes back. Each capture is a new note in
  the vault's Inbox, or the folder its Quick capture settings name, titled
  by the page's title, its first line or the time, with `source` and
  `created`, its files beside it and shown in it. Exports, as Markdown or
  web pages in a ZIP the plugin writes from the vault's files, and a
  database's CSV, go to the share sheet through `@capacitor/share`, and
  Send a copy sends a note's Markdown there. The emulator's and the
  simulator's smoke tests share a text and a link and find the notes in
  Inbox, and start the Capture shortcut cold, printing when the sheet was
  ready.
- Provisioning, first part: an account can be deactivated, which the
  server enforces whether the `scim` feature is on or off. It signs in no
  way: a password answers as a wrong one, no email code is sent, and a
  provider's sign-in says the account is deactivated. Its sessions, codes
  and API tokens end with it, while it keeps its workspaces, roles, grants
  and keys, and comes back as it was. It does not count as a workspace's
  owner, waits for no key and gets no mail, and members' lists and the
  console mark it **Deactivated**. The server's last active instance admin
  is never deactivated. A membership keeps its own role beside the roles
  its groups give, and core works it out from both; the tables of
  directories, their accounts and their groups are in place for the SCIM
  server and the LDAP pull that follow
  ([ADR 0085](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0085-a-directory-provisions-accounts-and-groups-by-scim-or-an-ldap-pull-and-deprovisioning-deactivates-before-it-removes.md)).
  Then SCIM users: with **Provisioning** on, the console's Directories
  page adds directories, each with its email domains and a bearer token
  shown once and kept as its hash, lasting a year unless the admin picks
  another length. Okta and Microsoft Entra ID provision accounts at
  `/api/scim/<directory>/v2`: `/Users` with filters, paging, `PUT` and
  `PATCH` in both providers' forms, and the discovery endpoints. A
  directory makes accounts with no password, takes over one at its
  domains, deactivates and reactivates them, and removes one by
  deactivating it, taking it out of every workspace and letting it go,
  unless a workspace it is in is on legal hold.
  Then SCIM groups: `/Groups` makes, renames, changes the members of and
  removes groups, in Okta's and Entra ID's forms. On the Directories page
  an instance admin gives a group's members a place in a workspace, as
  owner, admin or member; each change settles the places it touches in
  one transaction and disconnects those whose place changed. A member
  keeps the higher of its own role and its groups'; owners cannot lower
  it below them or remove it, and the members list says which group gives
  the place. The console's Workspaces page marks those with no active
  owner, and lists them alone when asked.
  Then the LDAP pull: an LDAP directory, as Active Directory or OpenLDAP,
  is added on the same page from a preset, read by the server with ldapts
  over `ldaps://` or StartTLS, its certificate checked against the
  system's authorities, a pasted one or a pinned fingerprint, its address
  under the outbound rules with `NETHER_LDAP_PRIVATE`, and its bind
  password sealed with `NETHER_SECRET_KEY`. Test the connection reads a
  few people and groups. Each directory runs every hour unless its admin
  picks another time, on one node at a time; Sync now runs it at once.
  People are known by objectGUID or entryUUID, so a renamed entry stays
  one account; groups come with their members from memberOf or the
  groups' member lists, nesting flattened, and give places as SCIM's do.
  Someone no longer read is deactivated and leaves the read groups,
  keeping their own places. A run changes nothing on any error, the first
  is a preview to apply, and one that would deactivate more than a tenth
  of the accounts, and more than five, waits for Run anyway. CI reads a
  real OpenLDAP and a Samba Active Directory domain controller, both
  built from Alpine's packages.
- Advanced permissions, first part: what a role may do is ten settings,
  which each built-in role fixes to what it has always given, and every
  check of the server reads them in place of a role's name. `/api/me`
  gives each workspace's as `may`. Advanced permissions is an enterprise
  feature of its own, `NETHER_ENTERPRISE_PERMISSIONS`, on the console's
  Features page; custom roles, groups' access and sharing domains follow
  ([ADR 0089](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0089-custom-roles-adjust-a-built-in-role-groups-are-granted-teamspaces-and-pages-and-a-workspace-may-share-only-within-its-domains.md)).
  - A guest who edits a page now sends its attachments, as its images:
    sending one takes edit access in General or in any teamspace or page,
    where it took a role other than a guest's.

### Changed

- The desktop app opens a large vault sooner: on 50,000 notes its last
  note shows at about 990 ms, against 1,440 before. The vault's files come
  from its index as one JSON text, where each of their values crossed
  MyGO's SQLite plugin as an object of its own.
- The app's commands are in one registry with its plugins', from which
  the menus, the palette and the shortcuts are made.
- Mermaid diagrams and query blocks are built-in plugins, drawn through
  the plugin API. An exported diagram is now a
  `<figure class="code-output" data-language="mermaid">`, and a diagram
  that cannot be drawn says "This block cannot be drawn".
- The slash menu's Diagram and Query come from the Mermaid and query
  plugins, after the built-in blocks.
- A block from a plugin Nether does not have says "No plugin here shows
  this block", with its type, where its card said only `pluginBlock`.
- The sidebar's Tags and Assigned, and the outline, backlinks and unlinked
  mentions beside a note, are built-in plugins' panels. The sidebar's tabs
  are now Notes, Search and Trash, then Tags and Assigned.
- Templates and periodic notes, Appearance and Keyboard shortcuts are tabs
  of the settings dialog, where they were dialogs of their own.
- The canvas and the graph are built-in plugins' views. With the canvas
  plugin off, New canvas waits for it.
- Boards, galleries, lists, calendars and timelines are the built-in
  Database layouts plugin's, keeping their names; the table stays the
  app's own.
- The desktop app keeps one copy of each link target, tag, heading and
  property value its notes' indexes repeat, as the vault's links load: on
  50,000 notes the page's heap is 10 MB smaller, and the app idles 5 MB
  lower.

### Fixed

- A note made through the API in a page that stops being shared on its
  own is no longer left listed nowhere. Its making waits until the page's
  unit is gone, then answers 409, and made again it goes where the page
  sat. Several locks are now held on one connection, so work holding two
  never waits for the lock pool.
- The server takes no note into a page's unit while the page stops being
  shared on its own. A move asked meanwhile, as an app asks that sees the
  page's notes listed where it sits while its unit is still there, waits
  until the unit is gone and is refused. Before, an app up to 0.1.0 could
  move them back into the unit, and once it was gone they went to the
  trash on every device. A move into a unit removed while it was asked is
  refused with 403, where it failed with 500.
- A device back from being away could skip a note stored at the same
  moment as another, when the server's database numbered the two in one
  order and committed them in the other. A workspace's stores now take
  their numbers in the order they commit, and the encrypted relay reads
  them in that order, which also holds across several server nodes
  ([ADR 0082](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0082-several-nodes-share-sync-through-valkey-take-their-order-from-postgresql-and-roll-out-one-at-a-time.md)).
- In an encrypted workspace, two devices changing a note at once now each
  get the other's change. Before, when the server answered their two
  changes out of order, as PostgreSQL may, one device could miss the
  other's change, and later syncs did not bring it. The relay now tells a
  device its change's number only after sending it every change numbered
  before it.
- A page that stops being shared on its own keeps its notes and files on
  every device. Before, an app that saw them listed where the page sat
  while the page's unit was still there could move them back into it, and
  once the unit was gone they went to the trash on every device; a device
  that heard the unit was gone before their new list could send them to
  the trash and fetch them again. An app now leaves a note or file where
  it is listed when the page's unit lists it too, and after letting a unit
  go it syncs the units it still opens again before it next compares
  lists.

## [0.1.0] - 2026-11-15

### Added

- `docker compose up`, in `deploy/docker`, starts the server with
  PostgreSQL 18, Valkey and volumes for its database and files, on
  `127.0.0.1:3000` unless `NETHER_PUBLISH` says otherwise, configured by a
  `.env` beside it; the server's log has the code that sets it up. CI
  checks it from setup to a restart and a restore on a new install
  ([ADR 0054](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0054-docker-compose-starts-the-server-with-postgresql-valkey-and-volumes.md)).
- The server's image, `ghcr.io/fzn0x/nether-server`, with the web app, for
  amd64 and arm64, pushed by each release as its version, its minor line
  and `latest`.
- `NETHER_REDIS_URL`: the server's rate limits count in that Redis or
  Valkey, so a restart forgets no tries and nodes count together; while it
  cannot be reached, the routes with a limit answer 503.
- A self-hosting guide: starting a server, setting it up, HTTPS behind a
  proxy, settings, updates, backups and restoring.
- The web app's build, `apps/web`, from the desktop app's sources: it signs
  in to the server that serves it, with its cookie, and lists the
  account's workspaces, each a vault kept in the browser's private file
  system with its index in SQLite's WebAssembly build, synced with the
  server and open offline once opened. Invitation links, sign-in email
  links and single sign-on come back to it; exports download, and
  imports come from the browser's file and folder pickers, ZIP files
  read in the page. The server serves it at `/` (`NETHER_WEB_APP`), with
  its content security policy; it installs as an app, and its service
  worker keeps its files, so it opens offline, the workspaces this browser
  keeps listed when the server cannot be reached
  ([ADR 0053](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0053-the-web-app-is-the-desktop-page-in-the-browser-signed-in-by-a-cookie.md)).
- A signed-in browser accepts an invitation into its account with its
  cookie, as the desktop app does with its token.
- End-to-end tests of the web app against a real server, in CI.
- Setting a new server up from the app: signing in to a server that has
  no account yet asks for the setup code from its log, with the admin's
  name, email address, password and the first workspace's name, in the
  desktop app and in the web app the server serves.
- Sessions in a cookie for the web app: signing in with
  `X-Nether-Session: cookie` keeps the token in an `HttpOnly` cookie, with
  a CSRF value sent back on every change; sync and relay sockets take it
  from the server's own pages; and the sign-in email links to the web app
  ([ADR 0053](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0053-the-web-app-is-the-desktop-page-in-the-browser-signed-in-by-a-cookie.md)).
- Server backups: scheduled, of the database and every attachment in one
  file, to a folder or an S3-compatible bucket, the newest kept
  (`NETHER_BACKUP`, `NETHER_BACKUP_HOURS`, `NETHER_BACKUP_KEEP`); made and
  restored by hand with `node dist/admin.js`; a backup of an older server
  restores into a newer one, migrated as it is restored, and CI runs the
  restore as documented
  ([ADR 0052](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0052-backups-are-the-server-s-own-files-restored-at-their-schema-then-migrated.md)).
- Sync and collaboration in every desktop build: the Sync menu, servers,
  members, spaces, sharing and notifications, which until now showed only
  in a build made with `VITE_NETHER_SYNC=on`. A build made with
  `VITE_NETHER_SYNC=off` leaves them out.
- Task assignment: **Your name…** in Settings, and an **Assigned** tab in
  the sidebar listing every row and note whose person properties name you,
  across all databases, by database, the soonest first, with each row's
  status and date; person fields offer the names the vault uses.
- Canvas cards show Markdown, notes' openings and links' sites; links,
  groups and notes are added from the toolbar, notes and canvases dragged
  from the sidebar, and images dropped from the computer; a note opened
  from a canvas opens beside it.
- Canvases are edited in the desktop app: text cards written in place,
  notes added, cards moved, resized, colored and removed, arrows drawn
  between them and labelled, undo and redo, all from the keyboard as well
  as the pointer; each change is saved to the `.canvas` file a moment after.
- Canvases in the desktop app: `.canvas` files show in the sidebar's trees
  and open in tabs beside notes, with their cards, groups, images, links and
  arrows, panned and zoomed, read in order by screen readers, and followed
  as another app changes them; **File**, **New canvas** makes one, in the
  open JSON Canvas format Obsidian keeps
  ([ADR 0051](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0051-canvases-are-json-canvas-files-drawn-with-the-page-s-own-elements.md)).
- Workspace search on the server, `GET /api/search`: every note an account
  may open, across the workspaces the server can read, with the app's
  query syntax, ranked titles first, with marked snippets; indexed as
  notes are stored, and once for those stored before
  ([ADR 0050](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0050-the-server-searches-what-it-can-read-indexed-as-notes-are-stored.md)).

### Fixed

- A note changed while sync was stopped, as in another editor while the
  app was closed, now syncs when sync starts again. Before, it went to the
  server only once someone else changed that note.

## [0.0.1] - 2026-11-01

### Added

- Delete folder takes a folder with notes or files in it, after asking how
  many go: each moves to the trash, and Restore puts them all back.
- Two built-in themes: Anime, with katakana and hiragana drifting up in
  rainbow colors, and Pixel grid, whose cells light up around the pointer
  in colors of their own; both keep text readable on panels, and respect
  reduced motion
  ([ADR 0049](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0049-built-in-themes-draw-an-effect-behind-the-app.md)).
- Icons before the names of the desktop app's menus and every menu item,
  from Lucide (ISC), which the sidebar's buttons use too; the sidebar
  starts a little wider, 336 pixels, so the menus fit on one line.
- The desktop app's sidebar can be resized by dragging its edge, which
  shows a line on hover, or with the arrow keys, and remembers its width;
  it has a shade of its own, lighter in the dark, and buttons, tabs and
  rows show a background under the pointer.
- New folders in the desktop app, from the sidebar, the File menu and a
  folder's own menu, which also makes notes and folders in it and deletes
  it while it is empty; the sidebar shows empty folders, and a moved
  folder takes its empty folders with it, leaving none behind
  ([ADR 0048](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0048-the-vault-knows-its-folders-empty-ones-too.md)).
- The sidebar's New note, New folder, New database and periodic note
  buttons are icons, each named by a tooltip with its shortcut.
- Menus at the top of the desktop app's sidebar, File, Note, View, Sync
  and Settings, with every command and its shortcut, so the graph,
  databases, import, appearance and sync no longer hide in the command
  palette; and a New database button beside New note
  ([ADR 0047](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0047-every-command-is-in-a-menu-at-the-top-of-the-sidebar.md)).
- The foundations of Phase 0: the license, the product requirements, the
  roadmap, the architecture and the first five decision records.
- `@nether/core`, the data model of notes, blocks, properties, databases,
  views, links and workspaces, with stable IDs and a versioned JSON form.
- `@nether/server`, a Fastify server with a health check, configured by
  environment variables, with every enterprise feature off by default.
- `@nether/desktop`, a MyGO app for Windows, macOS and Linux whose window
  shows the Nether page.
- The documentation site at https://fzn0x.github.io/nether/.
- `pnpm vault:generate`, which writes the reference vault of 50,000 notes
  that performance targets are measured on.
- `@nether/markdown`, which reads Markdown with Obsidian's syntax into
  Nether's blocks and writes notes back with every unchanged block byte for
  byte ([ADR 0006](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0006-markdown-file-format.md)), and a page on the
  documentation site about how notes are stored as Markdown.
- The desktop app opens a folder as a vault, from a dialog, the list of
  recent vaults or its command line, lists its notes, shows a note's
  Markdown, and follows the changes other apps make to the folder
  ([ADR 0007](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0007-vault-folder-and-local-index.md)).
- `@nether/storage`, the vault's index in SQLite, which brings itself up to
  date by size and modification time and keeps a note's ID when it moves.
- The note editor: notes open in a block editor that turns Markdown typed at
  the start of a line into blocks, and save back to their Markdown files as
  you type, rewriting only the blocks you changed.
- Rich blocks in the editor: a slash menu inserts any block; a handle beside
  each block drags it, or opens a menu that turns it into another type,
  moves, duplicates or deletes it, with a shortcut for each; math renders
  with KaTeX, code is highlighted, and Mermaid diagrams are drawn below their
  code, without the ELK layout, whose license is not compatible
  ([ADR 0009](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0009-math-code-and-diagrams.md)).
- Images, PDFs, audio and video in notes, from the vault or the web, found
  by their links as Obsidian finds them; pasted and dropped files go in the
  vault's `attachments` folder, never over another file
  ([ADR 0010](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0010-vault-files-in-notes.md)).
- Each note is a Yjs document, kept in the vault's index as you type
  before it is written to the file, as ADR 0003 decided. Another app's
  change to a note's file, made while Nether is open or closed, is merged
  into the note with what was typed meanwhile, character by character;
  nothing either side wrote is lost.
- Links between notes: `[[` suggests the vault's notes, by name, path or
  alias, and their headings after `#`; a link typed in full becomes a link;
  a link opens its note, and makes it when the vault has none by that name.
  Links find notes as Obsidian finds them. The vault's links are read in
  the background and kept, so a vault opens without reading every note
  again. A link to a heading or block opens the note there; `![[Note]]`
  embeds a note, its heading's section or a block, read only.
- The quick switcher, Ctrl+O, opens a note by its name, alias or path, and
  search, Ctrl+Shift+F, finds notes by their words and phrases, case and
  accents aside, filtered by tag, folder and property, with exclusions,
  each with the text around a match, offline.
- Beside each note, its outline and the notes that link to it, with the
  text around each link; a list of the vault's tags, nested ones under
  theirs, each showing its notes.
- Source mode: Ctrl+/ shows a note as its Markdown in a text editor, with
  find and replace and optional Vim keys, and goes back to blocks with
  nothing lost; a file's line endings stay as they are.
- Properties above each note, each with a type the vault remembers for its
  name, as Obsidian does, and an editor for that type: lists as chips,
  checkboxes, dates and numbers. They are written to the note's
  frontmatter, changing only the keys edited, and another app's changes
  merge with them key by key.
- Templates: Ctrl+N makes a note, blank or from any note, filling
  Obsidian's `{{title}}`, `{{date}}` and `{{time}}` variables, with formats
  and offsets, and putting the cursor at `{{cursor}}`. Today's note, and
  this week's and this month's when turned on, open with one click, made
  from their templates the first time. A vault moved from Obsidian starts
  from Obsidian's settings for them
  ([ADR 0011](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0011-templates-and-periodic-notes.md)).
- The trash: Move to trash sends a note to the vault's `.trash` folder,
  with Restore offered at once. The Trash tab lists what was deleted,
  restores a note where it was as the same note, and deletes notes for
  good, one at a time or all at once. Notes are deleted for good after 30
  days, or as many as the vault sets.
- Export: a note, its folder or the whole vault, as its Markdown files with
  the files they show, as web pages that link to each other with an index,
  or as a PDF on A4 or Letter, each note on a new page, with math, code,
  diagrams and embedded notes drawn as in the app
  ([ADR 0012](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0012-export-from-the-page.md)).
- Renaming a note from its name above it: every link to it, wiki or
  Markdown, in notes and in frontmatter, is rewritten to find it, keeping
  its heading, block and alias.
- The sidebar shows notes as folders, as pages within pages, or as a list.
  A note's pages are the notes in the folder beside it with its name, as
  Notion exports them ([ADR 0013](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0013-pages-in-the-folder-beside-a-note.md)).
  The trees open and close by click or key; dragging a note or folder
  moves it, a page with its pages, with every link rewritten; **+** makes a
  note in a folder or a page.
- The command palette, Ctrl+P, runs any action by its name, and every
  command can have a keyboard shortcut, changed in the Keyboard shortcuts
  list and kept in the vault; new defaults give today's note Ctrl+Shift+D,
  renaming F2, export Ctrl+Shift+E and the template settings Ctrl+,.
- Links to blocks from `[[Note#^`: the note's blocks are found by their
  text, and a block chosen without an ID gets one, written after it in
  its note's file as Obsidian writes them.
- Previews of web links: a link alone on its line shows as a card, and
  Show preview fetches the page's title, description and site, only then,
  keeping them in the vault; Open opens the page in the browser.
- Linux packages: an AppImage and a Flatpak, besides MyGO's Debian package
  and self-updating archive. Builds signed with an update key check for
  updates in the background, which the command palette turns off.
- The performance harness on the reference vault of 50,000 notes:
  `pnpm perf:bench` times search and parsing in Node.js, and
  `pnpm --filter @nether/desktop perf:ui` switching notes and typing in
  Chromium, and `tools/perf/desktop.ps1` times the desktop app's start,
  its memory and how soon it picks up a note another app writes, on
  Windows; they run before each phase's gate, not in CI
  ([ADR 0017](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0017-measure-performance-before-each-gate-not-in-ci.md)).
- Each paragraph of a note reads in the direction of its own text, so a
  paragraph in Arabic or Hebrew starts at the right, and the interface
  lays itself out right to left in a language written so
  ([ADR 0015](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0015-check-accessibility-and-lay-out-by-direction.md)).
- `nether ~/Notes Projects/Plan.md` opens the vault at the note named after
  it, by its path in the vault or on disk, before the note last open.
- `@nether/database`: a note is a database when its frontmatter's
  `database` key holds a schema of typed properties and views, named by
  their names; its rows are the notes in the folder beside it, and a view
  filters, sorts and groups them
  ([ADR 0018](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0018-a-database-is-a-note-with-an-obsidian-base-beside-it.md)).
- Databases in the app: **New database** makes a note whose rows are the
  notes beside it, shown below its text as a table. Properties are added
  and shown or hidden, rows added and opened, and values edited in their
  cells, each written to its row's frontmatter. Each view sorts by a
  column, filters by conditions, all or any, and groups by a property.
- Boards, lists and galleries: a view's layout shows its rows as a board
  with a column for each value of a select, multi-select, checkbox or
  person, its cards moved by dragging or by their Move to menu; as a list;
  or as a gallery of cards with a cover a file property names.
- Relations between databases: a property links a row to rows of another
  database, or both ways, the other row linking back; each end is a list
  of links in its row's frontmatter, kept in step as links are added and
  taken away
  ([ADR 0019](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0019-relations-are-links-both-ways-and-rollups-are-worked-out.md)).
  Links in a database's views show as the names of the notes they name,
  and filters compare them so.
- Real-time co-editing: a note open in the editor syncs live, so each
  edit reaches everyone with the note open as it is made, and the others'
  carets and selections show, each in a color of their own with their
  name ([ADR 0043](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0043-a-note-open-in-the-editor-syncs-live-with-awareness-for-carets.md)). An encrypted workspace's notes
  sync in rounds, for now.
- Each note's comments are a document of their own beside it, kept in the
  vault's index and synced with the note, through the relay in an
  encrypted workspace; those who may comment write them, and never the
  note's text
  ([ADR 0044](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0044-a-notes-comments-are-a-document-of-their-own-beside-it.md)).
  `@nether/editor` reads and changes their threads.
- Comments in the desktop app, in a vault linked to a workspace: a thread
  on the selection or a block, from **Comment on the selection**
  (Ctrl+Alt+M) or the block's menu; its text tinted in the note; and the
  **Comments** panel beside the note to reply, edit and delete one's own
  comments, resolve and reopen. Those who may only view read them. A
  Markdown export holds the notes' comments in `.nether/comments.json`.
- Notifications on the server: a client that sends a comment names the
  people it mentions, and the server tells those who may open the note,
  in a list for each account and by email through the admin's SMTP, with
  no text from an encrypted workspace; emails can be turned off, and
  notifications are kept 90 days
  ([ADR 0045](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0045-mentions-are-named-by-the-commenting-client-and-the-server-tells-those-who-may-open-the-note.md)).
- Mentions in the desktop app: typing @ in a comment offers the
  workspace's people, and those picked are kept with the comment and told
  through the server, once back online for a mention made offline.
  **Notifications**, at the foot of the sidebar, lists who mentioned you
  and where, opens the note and thread, marks them read, and turns emails
  off.
- Spaces and sharing in the desktop app: **Spaces** makes teamspaces,
  from a folder of the vault or anew, with their members and levels, and
  a private space; **Share this page** shares a page on its own with its
  subpages, restricted to its own people or not, gives members access and
  invites guests by a link ([ADR 0042](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0042-spaces-and-shared-pages-are-sync-units-each-with-its-own-vault-document.md)).
- Sync units in `@nether/sync-client`: the engine syncs the vault document
  of each unit the account opens, puts each note and file in the unit
  whose area holds its path, asks the server before moving a note from one
  unit to another, and takes the notes of a unit let go out of the vault.
- Sync units on the server: teamspaces and private spaces, each with its
  own vault document and people, at full access, edit, comment or view;
  the record of the unit each note is in, changed only by those who edit
  both units; and every document, list and version kept to the units an
  account opens ([ADR 0042](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0042-spaces-and-shared-pages-are-sync-units-each-with-its-own-vault-document.md)). Pages shared on their own,
  keeping the people where they sit unless restricted, their levels
  following the page tree; and guests, invited to a page at a level, who
  open the pages shared with them and nothing else.
- Workspace members: owners and admins list them, change their roles and
  remove them, and invite people with a link, which someone joins from the
  desktop app's Servers dialog, into their account there or a new one.
  Anyone may leave. A workspace always keeps an owner, and a change closes
  the person's open sync connections, so it applies at once.
- A note's history on this computer: the note as it was before each spell
  of editing, and every ten minutes during one, kept for 30 days or as many
  as set; **Show the note's history** shows what changed since each
  version, line by line, and restores one, keeping the note as it was
  first. For a workspace the server can read, the server keeps each note's
  state before each spell of editing too, for `NETHER_HISTORY_DAYS` (30
  by default), and the history shows its versions beside this computer's
  ([ADR 0041](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0041-a-notes-history-is-its-earlier-texts-kept-before-each-spell-of-editing.md)).
- Attachments sync: a vault's images, PDFs and other files go to the
  workspace once each and come to every computer that syncs it, are kept
  twice when changed on two computers at once, are encrypted for an
  encrypted workspace, and the sync line names any the server would not
  take ([ADR 0040](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0040-attachments-sync-by-path-and-hash-in-the-vault-document.md)).
- Attachments on the server: files kept by the SHA-256 of their bytes,
  once per workspace, on the server's disk or in an S3-compatible bucket
  (MinIO, Garage, R2, S3), checked against their hash when sent, and
  served so they cannot run scripts
  ([ADR 0039](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0039-attachments-are-kept-by-their-hash-on-disk-or-in-an-s3-bucket.md)).
- End-to-end encryption in the desktop app: an account turns it on in
  Servers and signing in, writing down the recovery phrase it shows once,
  and unlocks it on another computer with the phrase; Sync this vault makes
  encrypted workspaces and syncs them, and a member's app seals a
  workspace's key for the members waiting for it. The account's private
  key stays in the system's keychain.
- End-to-end encryption in `@nether/sync-client`: a 24-word recovery
  phrase that opens an account's private key, workspace keys sealed to
  each member, and every update of an encrypted workspace encrypted with
  XChaCha20-Poly1305 for its document before it leaves the device, synced
  through the server's relay; a device that cannot read an update stops
  rather than overwrite what it could not read.
- Encrypted workspaces on the server: accounts keep a public key and a
  private key only their recovery phrase opens, a workspace made encrypted
  holds its key sealed to each member, and its updates sync through
  `/api/relay`, which keeps them in order without reading them; Hocuspocus
  refuses them, so no note of one is ever stored in plain text
  ([ADR 0038](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0038-encrypted-workspaces-seal-a-key-to-each-member-and-relay-updates-the-server-cannot-read.md)).
- Sync this vault, in the desktop app's command palette: a vault syncs
  with a workspace on a server it is signed in to, its notes sent there and
  made on every computer that opens the workspace into an empty folder,
  with their IDs, links and history. Edits made on two computers merge, a
  note moved or removed on one is moved or trashed on the other, edits made
  offline wait to be sent, and the foot of the sidebar tells how sync is
  going. The sync engine loads only for a linked vault.
- `@nether/sync-client`, which syncs a vault with a workspace: a document
  listing the workspace's notes by ID and path, compared with the vault's
  notes by what the two last agreed on, and each note's document, synced
  when it changes on either side and caught up by number after a device
  was away, with what a device knows kept for edits made offline
  ([ADR 0037](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0037-a-vault-syncs-through-a-document-of-its-paths-and-its-notes-documents.md)).
- Servers and signing in, in the desktop app's command palette: connect
  to a Nether server by its address and sign in with a password, a code
  it emails, or its single sign-on in the system's browser, which comes
  back to the app on a loopback address. Each session's token is kept in
  the system's keychain, never in a file, and the app's requests to a
  server go through Go, outside the page's CORS
  ([ADR 0036](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0036-the-desktop-app-reaches-servers-through-go-and-keeps-tokens-in-the-keychain.md)).
- Sync on the server: Hocuspocus at `/api/sync`, on the API's port, syncs
  each note's Yjs document and each vault's list of notes for the members
  of their workspace, and read-only for its guests. Documents are kept in
  PostgreSQL, numbered each time they are stored, so a client asks which
  changed since it was last connected, and hears of each as it is stored
  ([ADR 0035](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0035-the-server-syncs-through-hocuspocus-beside-its-api-and-numbers-each-store.md)).
- Signing in with an OpenID Connect provider, such as Keycloak, Okta or
  Microsoft Entra ID: the app opens the provider in the browser and gets a
  session through a code and its PKCE verifier, as RFC 8252 describes. The
  provider's identity links to the account its verified address names, an
  invitation makes an account for whoever it invites, and
  `NETHER_OIDC_SIGN_UP` lets everyone the provider signs in have one
  ([ADR 0034](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0034-sign-in-with-openid-connect-through-the-server-and-back-to-the-app.md)).
- Signing in by email: a server with the admin's SMTP server, set by
  `NETHER_SMTP_URL` and `NETHER_MAIL_FROM`, emails a code of eight digits
  to an address that has an account, which signs in once within 15
  minutes. The link to sign in comes with the web app
  ([ADR 0033](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0033-sign-in-by-email-with-a-code-and-the-link-with-the-web-app.md)).
- Signing in to the server: an email address and password give a session
  token, which lasts 30 days unused and 90 at most and is kept only as its
  hash. People see and end their sessions and change their passwords, and
  a workspace's owners and admins invite others, who accept with a new
  account or the one they are signed in to. Signing in is limited by
  address and by account, and `NETHER_TRUST_PROXY` names the proxies whose
  forwarded addresses to believe
  ([ADR 0032](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0032-sessions-are-bearer-tokens-and-accounts-come-by-invitation.md)).
- The server keeps its data in PostgreSQL, set by `NETHER_DATABASE_URL`,
  and brings the database to its schema as it starts. A server with no
  account writes a setup code to its log, and `POST /api/setup` with that
  code makes the admin account, its password an argon2id hash, and the
  first workspace
  ([ADR 0031](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0031-the-server-keeps-its-data-in-postgresql-and-is-set-up-with-a-code-from-its-log.md)).
- Web pages import as notes named by their titles, their text as
  Markdown, their styles and scripts left behind; the HTML parser loads
  only to import
  ([ADR 0030](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0030-web-pages-import-through-the-syntax-tree-tools.md)).
- A Logseq graph imports with its folders, its page properties as
  frontmatter, namespaces as folders, journals named by their dates with
  Logseq's titles as aliases, block IDs and references, embeds and tasks
  written as Obsidian writes them, and every other line as it was
  ([ADR 0029](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0029-a-logseq-graph-keeps-its-folders-and-is-written-as-obsidian-writes.md)).
- A Notion export, Markdown and CSV in a ZIP file or in parts, imports as
  pages without Notion's IDs in their names, its databases as databases
  whose rows have their properties as frontmatter, and its links as wiki
  links, with every word of every page kept
  ([ADR 0028](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0028-a-notion-export-becomes-pages-and-databases-without-ids.md)).
- Import, in the command palette: an Obsidian vault or a folder of
  Markdown comes over byte for byte with its files, Markdown files as
  notes, and CSV tables as databases, each line a note with its cells
  typed as all its column's values read, into a folder the vault does not
  have yet; the desktop app reads what is imported and never writes it
  ([ADR 0027](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0027-imports-are-plans-made-from-sources-read-only.md)).
- Themes and CSS snippets: Appearance, in the command palette, shows a
  vault light, dark or as the system, with a theme from its
  `.nether/themes` folder and the snippets turned on from
  `.nether/snippets`, kept in the vault; the page's `data-mode` says which
  it shows, and themes set Nether's design tokens
  ([ADR 0026](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0026-themes-and-snippets-are-css-files-of-the-vault.md)).
- The graph view, Ctrl+G: the vault's notes and their links, every note's or
  those up to three links around the open note, kept to a filter written
  as a search is; drawn by Sigma with WebGL and laid out by ForceAtlas2 in a
  worker, smooth with 10,000 notes, and usable from the keyboard
  ([ADR 0025](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0025-graph-view-with-sigma-and-forceatlas2-in-a-worker.md)).
  `pnpm --filter @nether/desktop perf:graph` measures it.
- Unlinked mentions: beside a note, under its backlinks, the notes that
  write its name or an alias without linking it, each mention on its line;
  **Link** makes one a link, changing only its words in the file
  ([ADR 0024](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0024-unlinked-mentions-found-by-the-index-and-linked-where-written.md)).
- Synced blocks: a block of another note embedded by its ID,
  `![[Roadmap#^b1]]`, edits in place, and its edits are written to the block
  in its note, so every note that embeds it shows them. Every embed now
  follows its note as it changes, and read-only embeds are named for screen
  readers
  ([ADR 0023](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0023-synced-blocks-are-block-embeds-edited-in-place.md)).
- A database's view exports as CSV from its toolbar: the rows it keeps, in
  its order, with the properties it shows, as UTF-8 that spreadsheets read
  ([ADR 0022](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0022-a-database-exports-to-csv-as-its-view-shows-it.md)).
- Query blocks: a `base` code block in a note, written as Obsidian writes a
  base, shows the notes its filters find anywhere in the vault, by folder,
  tag or property, as a table, a list or cards, with its own formulas,
  sorts, groups and limits, and finds them again as notes change; the
  formula language gains Obsidian's `file.hasTag()`, `file.inFolder()` and
  `file.hasProperty()`, and `file.folder`, `file.ext` and `file.tags`
  ([ADR 0021](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0021-query-blocks-are-obsidian-bases-in-a-code-block.md)).
- Formulas: a property that works out each row's value from its others,
  in a small language Nether reads and runs itself, so a formula can do
  nothing but work out a value: arithmetic, text, dates and durations,
  logic, `if()` and a set of functions and methods, documented on the new
  Formulas page. A formula that cannot be read says why as it is written;
  one that fails for a row shows why in its cell
  ([ADR 0020](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0020-formulas-in-a-language-nether-reads-and-runs-itself.md)).
- Rollups: a property that works out, from the rows a relation links to,
  their count, the count of their values, the sum, average, lowest or
  highest of a number, or the earliest or latest of a date, each time a
  view shows it, never written to a row's file.
- Calendars and timelines: a calendar shows a month with each row on the
  day of its date, and makes a row on a day; a timeline shows six weeks
  with each row a bar from its date to its end.
- An Obsidian base beside each database, `Projects.base`, so Obsidian shows
  its rows and views: written from the database when it changes, and
  moved with it. A view's columns, grouping and filter changed in
  Obsidian, and views added or removed there, come back to the database;
  what only Obsidian has, as a sort, a limit or a map, stays in the base.
- A note's properties can be put in another order: drag one by the handle
  in the margin before it, or focus the handle and press the up or down
  arrow. The frontmatter keeps the order.
- A message at the top of the sidebar, as that a note is in the trash or
  why it could not come back, closes with its ×.
- A note's menu, on a right click or Shift+F10 in the sidebar: open,
  rename, make a copy, move to a folder, add tags, copy its link, path or
  full path, open it in the system's app for Markdown, show it in the
  file manager, export, version history and move to trash.
- Bookmarks: a note bookmarked from its menu or the command palette shows
  above the others in the sidebar, follows the note when it is renamed or
  moved, and is kept in `.nether/bookmarks.json` in Obsidian's shape; a
  vault from Obsidian starts with its bookmarks there.
- Merging a note into another from its menu: its text goes after the
  other's, its properties join the other's, every link to it leads to the
  other, keeping the heading or block it named, and it moves to the trash.
- Tabs, in one pane or two side by side: a note opens in a new tab from
  its menu, with Ctrl or Cmd and a click, or a middle click, and to the
  right in a second pane; Ctrl+Tab, Ctrl+Shift+Tab and Ctrl+W move between
  and close tabs, and the tabs are remembered for the vault
  ([ADR 0046](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0046-notes-open-in-tabs-in-at-most-two-panes-each-with-its-own.md)).

### Changed

- Sync and collaboration (the Sync menu, servers, members, spaces, sharing
  and notifications) are left out of the desktop app until the server is
  ready to run with `docker compose up`; a build made with
  `VITE_NETHER_SYNC=on` shows them, as the tests do.
- The database view, query blocks, and the import and appearance dialogs
  with the importers, load when a note or the user first needs them, not
  when the app opens: what it loads at start is 52 kB smaller, below
  Phase 1's, and it idles in less memory.
- On a vault of 50,000 notes the desktop app opens to the last note in
  about 1.2 s, down from 3.5 s, and settles at about 280 MB, down from
  0.5 to 1.2 GB. The vault shows as soon as its notes are listed, and its
  links load after the note it opens to, without the text around each
  link, which the backlinks panel reads for the notes it shows
  ([ADR 0014](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0014-load-a-vaults-links-lean-and-after-its-note.md)).
  The vault's index moves to schema version 6.
- A note's backlinks are found among the notes that write its name or an
  alias, and a change to the vault looks only at the notes it touched, so
  typing, opening a note, and reading a large vault for the first time no
  longer work out every link in it again: on the reference vault, with the
  CPU at half speed, switching notes takes 65 ms where it took 101 ms, and
  each key shows in the next frame
  ([ADR 0016](https://github.com/fzn0x/nether/blob/273ff4d35ae162cf4ebbc4422dac53d7e26d529c/docs/adr/0016-find-backlinks-by-the-names-links-write.md)).

### Fixed

- In the dev server, opening the graph the first time no longer reloads
  the page back to the start screen: the graph's layout worker's packages
  are bundled with the rest as the server starts.
- A person property is edited as a list of names, as its value is kept,
  where it was edited as one line of text that a database could refuse.
- A note's properties fit the room beside the outline: in a mid-sized
  window their values no longer shrink to a sliver.
- A vault with folders and no notes shows its folders, so the first folder
  made in an empty vault appears at once, rather than "This vault has no
  notes yet." until a note is made.
- The desktop app run with `pnpm dev` reads a vault's links again: its
  link index worker loaded the browser build of an entity decoder, which
  needs a `document` a worker has not, and stopped before its first note,
  leaving tags, outlines and backlinks empty. A worker that fails now says
  so in the sidebar.
- A property in a narrow pane or window keeps its value in the wide
  column and its type in the narrow one, and a note's buttons wrap rather
  than run past its pane.
- Opening a folder as a vault for the first time no longer fails with
  "table settings already exists" (or another table) when the app opens
  it twice at once: a second migration of the new index finds the first
  has run, and carries on from there.
- A note's sync no longer waits for ever when the server never lets it in,
  as when it signed in just as the last sync of that note left: it waits
  for the last to go, and asks again or fails for the next round.
- Stopping sync no longer waits for ever when it stops while a note is
  still loading to sync: the note is not synced once sync has stopped.
- A note moved while sync was still fetching other notes stays where it
  was moved, where sync could move it back to where it came from.
- The desktop app keeps what the relay knows of each document of an
  encrypted workspace between runs, where each start asked for every
  update again.
- A dialog opened just after a note no longer loses its focus to the
  note's editor; dialogs keep focus while they are open.
- Every dialog opens with focus in it, so Escape closes the template
  settings too.
- Screen readers read rendered math as the math, not as a hint.
- Highlighted text in the dark theme, and tags and links in a note in
  the light theme, meet WCAG AA's contrast.
- While the link index read notes for the first time, the backlinks
  panel could miss the text around their links.
- A property emptied in Nether is written `key:`, as Obsidian writes it,
  not `key: null`, and a comment after a property's value stays when the
  value changes.
- An embed within a line of text, as `Today: ![[Roadmap]]`, counts as a
  link: the note it names lists it among its backlinks, and renaming that
  note rewrites it.
- Two values added one after another to a database's relation or
  multi-select cell are both kept: the second no longer writes the list
  as the cell showed it before the first was read back.

[Unreleased]: https://github.com/fzn0x/nether/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/fzn0x/nether/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/fzn0x/nether/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/fzn0x/nether/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/fzn0x/nether/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/fzn0x/nether/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/fzn0x/nether/releases/tag/v0.0.1
