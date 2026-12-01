---
title: What Nether is
description: What Nether is, the principles it follows, what it does, and what is free.
---

Nether is an open-source workspace that combines Obsidian's local-first,
linked notes with Notion's databases and collaboration. Notes are plain
Markdown files you own; the same notes can become databases, wikis and
shared projects, without depending on anyone's cloud.

## Principles

When two of these conflict, the higher one wins.

1. **You own your data.** Every note exports as standard Markdown with YAML
   frontmatter, with its attachments, at any time and with no loss of text.
   Databases export to CSV and Markdown.
2. **Local first, server optional.** The desktop app works fully offline
   with no account. A server adds sync, collaboration, sharing and
   publishing, and is never needed for writing.
3. **Self-hosting comes first.** One `docker compose up` starts a working
   server, and any hosted service runs the same code.
4. **Fast on large workspaces.** Opening the app, switching notes and
   searching stay fast at 50,000 notes.
5. **Structure is optional.** A note starts as plain writing; properties,
   database views and templates come when you want them.
6. **Extensible.** Nether's own features use the same plugin API as
   everyone else's, wherever practical.
7. **Private by default.** No telemetry unless you opt in, and end-to-end
   encryption for sync.
8. **Bring your own AI.** Any OpenAI-compatible endpoint, Anthropic, or a
   local model, configured by you; Nether depends on no AI vendor.

## Everything is free

Nether is licensed under the
[AGPL-3.0-or-later](https://github.com/fzn0x/nether/blob/main/LICENSE). The
desktop app, the self-hosted server and every feature, enterprise features
such as single sign-on and audit logs included, are free. There are no paid
editions, no license keys and no seat limits, and nothing phones home.

## What it does

**Notes.** The desktop app keeps a vault of Markdown notes with the block
editor, links and backlinks, tags, search, templates and export. Notes turn
into databases with six views, relations, rollups and formulas, with the
graph, the canvas, themes, and importers from Obsidian, Notion, Logseq, HTML
and CSV. [PDFs](../pdfs/) open in a view of their own and in the notes that
embed them, their words or areas highlighted and commented on, each
highlight Markdown that Obsidian reads. [Buttons](../buttons/) in a note,
written as Obsidian's Meta Bind writes them, run commands, make notes from
templates and set properties, and a database's
[triggers](../databases/#triggers) set a row's properties when one becomes
a value.

**Sync and sharing.** A server you
[start with one `docker compose up`](../self-hosting/) syncs your vaults,
with end-to-end encryption, spaces and sharing, co-editing, comments and
mentions, history and backups, and serves the web app.
[Share links](../servers/#share-links) open a page to anyone with one, with
no account, to read, to comment on or to edit. A page or a folder
[publishes](../publishing/) as a site the server draws for anyone, on a
domain of your own if you like, its links only between its own pages.

**Plugins and the API.** Nether's own diagrams, panels, canvas, graph and
database layouts are built-in plugins on the [plugin API](../plugins/).
Plugins from a vault run in a sandbox, with only what each device approved
for them, and plugins and themes install from Nether's directory. The
server's [REST API](../api/) reads and writes notes, databases and search
for scripts, with personal access tokens, and its webhooks tell other
services when notes change. The [web clipper](../clipper/) saves pages and
selections from Chrome and Firefox as Markdown.

**AI you bring.** [Writing assist](../ai/) rewrites, fixes, summarizes,
translates or continues what you select, with an AI provider you bring, in
the desktop app and in the web app through its server.
[Search by meaning](../ai/#search-by-meaning) finds notes by what they are
about, [asking your notes](../ai/#asking-your-notes) answers from them, each
citation a link to its passage, and
[building with AI](../ai/#building-with-ai) makes a database, a template or
a project plan from a description, previewed before it is made.

**Integrations.** The [integrations](../integrations/) show a day's events
from ICS feeds, CalDAV accounts and Google Calendar beside a daily note, and
GitHub's issues and pull requests, Google Drive's files and Slack's messages
where they are linked, in the desktop app and the web app. Each secret is
kept in the system's keychain or sealed on your server, through an app of
your organization's own, and a workspace's changed notes can post to a
Slack channel.

**For organizations.** Enterprise features are free and off until an
instance admin turns them on in the [admin console](../admin/), which lists
every workspace and sets how long sessions last. AI keeps to the
[endpoints](../admin/#ai-endpoints) an organization approves.
[Single sign-on](../admin/#single-sign-on) goes through SAML and OpenID
Connect providers, and can be required.
[Data policies](../admin/#data-policies) set public sharing, export,
retention and legal hold. [Provisioning](../admin/#provisioning) makes,
changes and deactivates accounts and groups from Okta or Entra ID by SCIM,
or by reading Active Directory or OpenLDAP.
[Advanced permissions](../admin/#advanced-permissions) bring custom roles,
groups given teamspaces and pages, and workspaces that share only within
their email domains. [Audit logs](../admin/#audit-logs) record every
sign-in, permission change, share, export and deletion, chained so a change
shows, and send them to a SIEM by syslog or a webhook.
[High availability](../high-availability/) runs several server nodes,
upgraded one at a time, on Kubernetes with the [Helm chart](../kubernetes/).

**On phones.** The [Android and iOS apps](../install/#on-android) keep
vaults on the phone, sync while they are open, and
[capture](../writing/#quick-capture-on-a-phone) from their icon's shortcuts
and the share sheet.

[Install](../install/) the desktop app to start. The
[architecture](https://github.com/fzn0x/nether/blob/main/docs/architecture.md)
explains how Nether is built.
