---
title: What Nether is
description: Nether is an open-source workspace of Markdown notes you own, with databases and sync.
---

Nether is an open-source workspace that joins Obsidian's local-first,
linked notes with Notion's databases and collaboration. Notes are plain
Markdown files you own. The same notes can become databases, wikis and
shared projects, with no one's cloud in between.

## What you can do

- **Write and organize.** [Vaults and folders](../vaults/) hold your notes.
  [Writing](../writing/) covers blocks and Markdown, and
  [Links and the graph](../links/) joins notes. [Search, import and
  export](../search/) finds and moves them, and
  [Templates and daily notes](../templates/) starts new ones.
- **Add structure.** [Properties and databases](../databases/) turn notes
  into tables, boards and calendars, with [formulas](../formulas/). The
  [canvas](../canvas/) lays notes out freely, and [PDFs](../pdfs/) open and
  highlight in place.
- **Use AI you bring.** [AI](../ai/) rewrites, searches by meaning, answers
  from your notes and builds databases, with a provider you set up.
- **Make it yours.** [Customize](../appearance/) themes, shortcuts and CSS.
  [Plugins](../plugins/) add features, and the [REST API](../api/) lets
  scripts read and write notes.
- **Sync and share.** [Servers and sync](../servers/) cover co-editing,
  comments and end-to-end encryption. [Share and publish](../publishing/)
  covers share links and public sites. [Integrations](../integrations/)
  and the [web clipper](../clipper/) bring other tools in.
- **Run a server.** [Self-hosting](../self-hosting/) starts one with Docker
  Compose. [Kubernetes](../kubernetes/) runs several nodes. The
  [admin console](../admin/) holds the enterprise features, which are free
  and off until an admin turns them on.

## Everything is free

Nether is licensed under the
[AGPL-3.0-or-later](https://github.com/fzn0x/nether/blob/main/LICENSE).
The desktop app, the self-hosted server and every feature are free,
enterprise features such as single sign-on and audit logs included. There
are no paid editions, no license keys and no seat limits, and nothing phones
home.

## Principles

When two of these conflict, the higher one wins.

1. **You own your data.** Every note exports as standard Markdown with YAML
   frontmatter and its attachments, at any time, with no loss of text.
   Databases export to CSV and Markdown.
2. **Local first, server optional.** The desktop app works fully offline
   with no account. A server adds sync, collaboration, sharing and
   publishing. Writing never needs one.
3. **Self-hosting comes first.** One `docker compose up` starts a working
   server. Any hosted service runs the same code.
4. **Fast on large workspaces.** Opening the app, switching notes and
   searching stay fast at 50,000 notes.
5. **Structure is optional.** A note starts as plain writing. Properties,
   database views and templates come when you want them.
6. **Extensible.** Nether's own features use the same plugin API as
   everyone else's, wherever practical.
7. **Private by default.** No telemetry unless you opt in, and end-to-end
   encryption for sync.
8. **Bring your own AI.** Use any OpenAI-compatible endpoint, Anthropic or a
   local model. Nether depends on no AI vendor.

[Install](../install/) the app to start. The
[architecture](https://github.com/fzn0x/nether/blob/main/docs/architecture.md)
explains how Nether is built.
