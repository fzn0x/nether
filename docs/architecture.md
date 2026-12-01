# Architecture

Nether is a TypeScript monorepo: one shared core runs in every client, each
client keeps a local database and works offline, and an optional server
syncs CRDT updates between them. Clients talk to the server only to sync
and share.

## Principles

When two goals conflict, the higher principle wins.

1. **Users own their data.** Every note can be exported as standard Markdown with YAML frontmatter, plus attachments, at any time, with no loss of text. Databases export to CSV and Markdown. No feature may lock content in a proprietary format.
2. **Local-first, server-optional.** The desktop app works fully offline with no account. A server adds sync, collaboration, sharing and publishing; it is never required for writing.
3. **Self-hosting is a first-class path.** One `docker compose up` starts a working server. A hosted server runs the same code as a self-hosted one.
4. **Fast on large workspaces.** Opening the app, switching notes and searching stay fast at 50,000 notes ([targets](../tools/perf/)).
5. **Structure is optional.** A note starts as plain writing. Properties, database views and templates are added when the user wants them, never forced.
6. **Extensible by default.** Core features use the same plugin API that third-party plugins use, wherever practical.
7. **Private by default.** No telemetry unless the user opts in. End-to-end encryption is available for sync.
8. **AI is bring-your-own.** Nether never ships a hard dependency on one AI vendor. Users or admins configure any OpenAI-compatible endpoint, Anthropic, or a local model.

## Overview

```mermaid
flowchart TB
  desktop["Desktop (MyGO)<br/>Markdown vault + SQLite<br/>works with no server"]
  web["Web app (React)<br/>IndexedDB offline cache<br/>served by the server"]
  mobile["Mobile (Capacitor)<br/>SQLite + offline edits<br/>syncs when online"]
  subgraph server["Nether server: one Docker image, self-hosted or hosted"]
    sync["Sync<br/>Hocuspocus, Yjs"]
    api["API<br/>Fastify: search, share, publish"]
    auth["Auth<br/>password, magic link, OIDC"]
    ee["enterprise/<br/>SAML, SCIM, audit<br/>free, off until an admin turns it on"]
  end
  pg[("PostgreSQL<br/>metadata, Yjs history, search")]
  redis[("Redis or Valkey<br/>rate limits; fan-out with HA")]
  files[("File storage<br/>local disk or S3-compatible")]
  desktop <-->|Yjs sync and REST| server
  web <--> server
  mobile <--> server
  server --> pg
  server --> redis
  server --> files
  style ee stroke-dasharray: 5 5
```

## Stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript for the web, mobile and server apps and the shared packages; Go for the desktop app's native side |
| Monorepo | pnpm workspaces and Turborepo |
| Editor | TipTap 3 on ProseMirror; CodeMirror 6 for source mode |
| Markdown | remark and micromark, with Nether's extensions for Obsidian's syntax |
| Real-time data model | Yjs: one document per note, one per vault |
| Sync server | Hocuspocus, inside the server's Node service |
| Server framework | Fastify |
| Server database | PostgreSQL 16 or later: metadata, permissions, Yjs updates, full-text search |
| Cache and pub/sub | Redis or Valkey: the rate limits' counts now; presence and sync fan-out across nodes with high availability |
| File storage | Local disk or any S3-compatible store (MinIO, R2, S3) |
| Client storage | SQLite with FTS5; on the desktop, Markdown files in the vault too |
| Desktop | MyGO, its main window a web page with the shared UI |
| Mobile | Capacitor, reusing the web UI |
| Web | React and Vite |
| Graph view | Sigma.js, its layout by ForceAtlas2 in a worker |
| Canvas | The open JSON Canvas format |
| Server search | PostgreSQL full-text search |
| Sign-in | Email and password, magic links, OIDC; SAML as an enterprise feature |
| Deployment | A Docker image with Compose, and a Helm chart for Kubernetes |
| License | AGPL-3.0-or-later for everything, contributions under the DCO |

## Data model

- Every note has a stable ID, independent of its title and file path, so
  renames never break links.
- On the desktop, each note is mirrored to a `.md` file in the user's
  vault folder. Edits made to that file by other apps are detected and
  merged into the note's CRDT.
- Every block has a stable ID, so it can be linked, embedded and commented
  on.
- A database is a note with a schema, and its rows are notes with
  properties: everything stays a note, as in Obsidian, while databases
  work as in Notion.
- A vault, also called a workspace, is the unit of sync, permission and
  encryption.

## Repository layout

| Folder | What it holds |
| --- | --- |
| [`apps/desktop`](../apps/desktop/) | The desktop app (MyGO) |
| [`apps/web`](../apps/web/) | The web client (React and Vite) |
| [`apps/mobile`](../apps/mobile/) | The iOS and Android apps (Capacitor) |
| [`apps/server`](../apps/server/) | The API and sync server |
| [`apps/docs-site`](../apps/docs-site/) | The user and admin documentation |
| [`packages/core`](../packages/core/) | The data model: notes, blocks, properties, databases, views, links, workspaces |
| [`packages/editor`](../packages/editor/) | The block and Markdown editor |
| [`packages/markdown`](../packages/markdown/) | Markdown to and from Nether's documents, frontmatter, import and export |
| [`packages/storage`](../packages/storage/) | Local SQLite and the vault file watcher |
| [`packages/sync-client`](../packages/sync-client/) | The Yjs provider, the offline queue, end-to-end encryption |
| [`packages/database`](../packages/database/) | Database views, filters, formulas, relations |
| [`packages/search`](../packages/search/) | Indexing and queries |
| [`packages/graph`](../packages/graph/) | The link index, backlinks and the graph view |
| [`packages/canvas`](../packages/canvas/) | The whiteboard, in the JSON Canvas format |
| [`packages/plugin-api`](../packages/plugin-api/) | The public, versioned plugin SDK, under MIT: manifests, `definePlugin` and the messages to the app; the host that runs plugins, and the built-in plugins such as Mermaid diagrams, query blocks, tags, backlinks, the canvas, the graph and the database layouts, are in `apps/desktop/src/plugins` |
| [`packages/ai`](../packages/ai/) | The provider-agnostic AI adapter |
| [`packages/ui`](../packages/ui/) | Shared components, themes and design tokens |
| [`tools/vault-generator`](../tools/vault-generator/) | The generator of the 50,000-note reference vault for performance tests |
| [`enterprise`](../enterprise/) | SSO, SCIM, audit logs, policies, advanced permissions, the admin console, high availability: free, same license |
| [`deploy`](../deploy/) | The Docker image, Compose file and Helm chart |
