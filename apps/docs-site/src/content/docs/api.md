---
title: REST API and webhooks
description: Read and write notes, query databases and search with a token, and get webhooks.
---

A Nether server has a REST API under `/api/v1`. A personal access token
reads and writes the Markdown of your notes, reads databases, adds rows
and searches. Webhooks tell other services when notes change.

## Quick start

1. In the app, open **Servers and signing in**, choose **API tokens** on
   your server, name the token, and click **Make the token**. Copy it. It
   starts with `nether_` and shows once.
2. Call the API:

```sh
curl https://nether.example.org/api/v1/workspaces \
  -H "authorization: Bearer $NETHER_TOKEN"
```

## Tokens

A token acts as your account, narrowed. Its access is **read**, or
**write**, which also reads. It reaches every workspace you belong to, or
one. It expires after 1 to 366 days, or never.

- It reaches what your account can open when it is used. Leave a
  workspace or lose a page, and the token loses it too.
- It works only under `/api/v1`. It cannot sync, sign in, change your
  password or make tokens.
- Signing out or changing your password leaves tokens as they are.
  Revoke the ones you no longer use.
- An account has at most 100 tokens. The server keeps only a hash and the
  last four characters.

**In the app**, use **API tokens** under your server in **Servers and
signing in**, or in the **Sync** menu of a vault that syncs. Name the
token, choose access, workspace and expiry (90 days by default), and type
your password. **Make the token** shows it once, with **Copy**. The list
shows when each was last used, with **Revoke**.

**Through the API**, sign in for a session, then make the token:

```sh
curl https://nether.example.org/api/sessions -H 'content-type: application/json' \
  -d '{"email":"ada@example.org","password":"your password"}'

curl https://nether.example.org/api/tokens \
  -H "authorization: Bearer $SESSION" -H 'content-type: application/json' \
  -d '{"name":"Backups","access":"read","expiresInDays":90,"password":"your password"}'
```

| Field           | What it is                                      |
| --------------- | ----------------------------------------------- |
| `name`          | What the token is for                           |
| `access`        | `read` or `write`                               |
| `workspace`     | The one workspace it reaches; without it, all   |
| `expiresInDays` | 1 to 366; without it, never                     |
| `password`      | Your password                                   |

With single sign-on there is no password: make the token within ten
minutes of signing in and leave `password` out. With a session,
`GET /api/tokens` lists tokens without the token itself, and
`DELETE /api/tokens/<id>` revokes one at once.

## Rules

| Topic | Rule |
| --- | --- |
| Auth | `Authorization: Bearer <token>` |
| Format | JSON in and out. Errors: `{ "statusCode": 404, "error": "Not Found", "message": "…" }` |
| IDs | Lowercase UUIDs. A note keeps its ID when moved or renamed, so store IDs, not paths |
| Pages | Lists give 100, up to 1,000 with `limit`. Send `next` back as `after`. `null` is the last page |
| Limits | 300 requests a minute per account, with 120 searches and 120 writes |
| Encrypted workspaces | Listed, but their notes answer 409. Read them in the app |
| Export off | A [data policy](../admin/#data-policies) can keep text on the server. Markdown, rows and search in that workspace answer 403, all-workspace search skips it, and writes answer with the note's ID, path, title and time only |
| Browsers | No CORS headers. Call from a script or server |

| Status | Means |
| --- | --- |
| 400 | Frontmatter is not YAML |
| 403 | You cannot write at that path, or export is off |
| 404 | Not found, not reached by the token, not openable, or in the trash |
| 409 | Encrypted workspace; path exists in any letter case; `Private/` before the app made your private space; a page stopped being shared as the note was made in it (make it again); duplicate row title |
| 412 | `If-Match` no longer matches. Read the note again and redo your change |
| 429 | Rate limit. `Retry-After` gives seconds |

## Endpoints

Paths are under `/api/v1`.

| Method and path | Does | Needs |
| --- | --- | --- |
| `GET /me` | The account and token in use | read |
| `GET /workspaces` | Workspaces the token reaches | read |
| `GET /workspaces/{w}/notes` | Notes you can open. `?folder=Projects` limits to a folder | read |
| `GET /workspaces/{w}/notes/{n}` | One note, with Markdown | read |
| `POST /workspaces/{w}/notes` | Makes a note at a path. 201, with `Location` | write |
| `PUT /workspaces/{w}/notes/{n}` | Replaces its Markdown. Answers with a new `ETag` | write |
| `DELETE /workspaces/{w}/notes/{n}` | Sends it to every device's trash, restorable. 204 | write |
| `GET /workspaces/{w}/databases` | The [databases](../databases/) and their schemas | read |
| `GET /workspaces/{w}/databases/{n}` | One database | read |
| `GET /workspaces/{w}/databases/{n}/rows` | Its rows: notes in the folder beside it, not below. View filters and sorts are not applied | read |
| `POST /workspaces/{w}/databases/{n}/rows` | Adds a row. 201 | write |
| `GET /search?q=` | [Search](../search/). `workspace` limits to one, `limit` up to 50 | read |

Workspaces answer with `role` (always `owner`, `admin`, `member` or
`guest`, a custom role's base), `customRoles` (each with the `group` that
gives it, or `null`) and `encryption`. A database lists `schema` with its
`properties` and `views`. Search takes words with the last as a prefix,
`"phrases"`, `-words`, and `tag:`, `path:` and `prop:` filters.

A note:

```json
{
  "id": "3b9a7e21-…",
  "workspace": "8d0f5c3e-…",
  "path": "Projects/Launch.md",
  "title": "Launch",
  "tags": ["plan", "release"],
  "properties": { "status": "Doing", "tags": ["plan"] },
  "markdown": "---\nstatus: Doing\n---\n# Launch\n\nShip it #release\n",
  "updatedAt": "2026-11-17T09:58:12.000Z"
}
```

Lists give each note's `id`, `path`, `title`, `tags` and `updatedAt`;
rows give `id`, `path`, `title`, `properties` and `updatedAt`. A search
result has `workspace`, `workspaceName`, `note`, `title`, `path`,
`snippet` and `matches` (offsets in `snippet`). Its `encrypted` names
workspaces it could not search.

- `Accept: text/markdown` returns the Markdown alone.
- A note open in the app is read with its latest edits.
- The `ETag` header names the note as read. Send it as `If-Match` to
  change or delete only if no one else has.

### Writing

Writing needs a **write** token and edit access where the note is: a
teamspace you edit, a page shared with you to edit, your private space,
or the General space as a member. Open notes update, devices sync, and
history keeps the old text.

```sh
curl https://nether.example.org/api/v1/workspaces/$WORKSPACE/notes \
  -H "authorization: Bearer $NETHER_TOKEN" -H 'content-type: application/json' \
  -d '{"path":"Inbox/Call Ada.md","markdown":"---\nstatus: Todo\n---\nAbout the launch.\n"}'
```

- A path is folders and a name ending in `.md`. A name cannot hold
  `/ \ : * ? " < > |`, start with a dot, or end with a dot or space.
- The path decides where it goes: a teamspace's folder, `Private/`, or
  the folder beside a shared page.
- `PUT` takes `{ "markdown": "…" }` or the file as `text/markdown`. Only
  differing text changes, so links and comments on kept blocks stay.
  Without `If-Match`, your text wins over what others typed since.
- A note is at most 5 MB.
- A row is `{ "title": "Site", "properties": { "status": "Doing" },
  "markdown": "…" }`. `properties` override frontmatter. The title is a
  file name under the path rules.
- Moving and renaming through the API is not built yet.

## Webhooks

A webhook posts to your address when a note is made, changed or deleted.
A workspace's owners and admins manage them. An end-to-end encrypted
workspace has none. A workspace has at most 20.

**In the app**, in a vault that syncs with the workspace, choose
**Workspace webhooks** in the **Sync** menu. Type the address, choose what
it sends, a folder if you like, and what to tell of, then **Add the
webhook**. Its secret shows once, with **Copy**. **Add to Slack**, where
the admin set up a Slack app, makes one for a channel, see
[Integrations](../integrations/). Each webhook has **Edit**, **Turn off**
or **Turn on**, **New secret**, **Send a test**, **Recent events** and
**Remove**.

**Through the API**:

```sh
curl https://nether.example.org/api/v1/workspaces/$WORKSPACE/webhooks \
  -H "authorization: Bearer $NETHER_TOKEN" -H 'content-type: application/json' \
  -d '{"url":"https://hooks.example.org/nether","events":["note.created","note.deleted"]}'
```

| Field | What it is |
| --- | --- |
| `url` | Where events go |
| `events` | Any of `note.created`, `note.updated`, `note.deleted`. All three without it |
| `format` | `standard` (default) or `slack` |
| `folder` | A vault path such as `Projects/Launch`. Without it, every note |

The answer, 201, holds the `secret`, starting `whsec_`. It shows once.
Keep it with the service that checks events.

| Route under `/api/v1/workspaces/{w}` | Does |
| --- | --- |
| `GET .../webhooks` | Lists, without secrets (read) |
| `POST .../webhooks` | Makes one (write) |
| `GET .../webhooks/{id}` | Gives one (read) |
| `PATCH .../webhooks/{id}` | Changes `url`, `events`, `format`, `folder` or `enabled` (write) |
| `DELETE .../webhooks/{id}` | Removes it (write) |
| `POST .../webhooks/{id}/secret` | New secret, replacing the old at once (write) |
| `POST .../webhooks/{id}/test` | Sends `webhook.test` (write) |
| `GET .../webhooks/{id}/deliveries` | Last 50 events: type, sent or not, tries, last answer or error (read) |

### Events

```json
{
  "type": "note.updated",
  "timestamp": "2026-11-17T10:00:00.000Z",
  "data": {
    "workspace": "8d0f5c3e-…",
    "note": "3b9a7e21-…",
    "path": "Projects/Launch.md",
    "title": "Launch"
  }
}
```

| Event | Sent when |
| --- | --- |
| `note.created` | A note is made or restored from the trash |
| `note.updated` | Text or properties change, or it is moved or renamed |
| `note.deleted` | It is deleted. `path` is where it was |

- An event never holds the note's text. Read it with your own token.
- Rows are notes. Comments send no events.
- A burst is one event: sent 30 seconds after a note's last change, or
  five minutes after its first. A note made and deleted within that time
  sends nothing.
- A webhook acts as its maker. It tells only of notes they can open when
  sent. When they leave the workspace, it goes.
- `format: "slack"` posts `{"text": ...}` for Slack and Mattermost, with
  the title, folder, workspace name and, where `NETHER_PUBLIC_URL` is set,
  a link. Never the text. It is not signed: the address is the secret,
  shown in the list without its last part. A change with no `url` keeps
  it.

### Check a signature

Events follow [Standard Webhooks](https://www.standardwebhooks.com/).

| Header | Holds |
| --- | --- |
| `webhook-id` | The event ID, the same on each try. Drop one already seen |
| `webhook-timestamp` | Seconds when sent. Refuse old ones |
| `webhook-signature` | `v1,` and the base64 HMAC-SHA256 of `{webhook-id}.{webhook-timestamp}.{body}`, keyed by the bytes of the base64 after `whsec_` |

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function isFromNether(secret, headers, body) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return headers["webhook-signature"].split(" ").some((signature) => {
    const given = Buffer.from(signature.replace(/^v1,/, ""), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

Check the body as it arrived, before parsing.

### Delivery

- Answer 2xx within 10 seconds. Anything else, a redirect too, fails.
- Retries come after 1 minute, 5 minutes, 30 minutes, 2, 6 and 12 hours,
  and a day, a little early or late. Then the event is dropped.
- One event at a time goes to a webhook, oldest first. Read `timestamp`
  rather than rely on order.
- Three days of failure with no success turns it off, and its maker is
  emailed if the server sends email. `PATCH` `"enabled": true` once it
  answers.
- The address is `https://` and public. The server refuses `localhost`,
  `10.0.0.5`, `169.254.169.254` and the like, when saving and on each
  send. For your own network, the admin sets `NETHER_WEBHOOK_PRIVATE`,
  and those addresses may use `http://`.

## Connections

The apps keep each account's connections to other services on the
server, for [integrations](../integrations/). These routes take the
account's session, not a token. A token neither reads nor uses a
connection.

| Route | Does |
| --- | --- |
| `GET /api/integrations` | `on`, `keepsConnections`, `http` as the admin set them; `apps` (`github`, `google`, `slack`); the account's `connections` with `id`, `service`, `name`, `account`, `address`, `web`, `origins`, never a secret |
| `POST /api/integrations/connections` | Adds one: `service` (`ics` or `caldav`), `name`, `address`, and `user` and `password` where needed. 201; `400` for an address it does not reach; `422` with `problem` when the service does not answer as one. 50 an account |
| `PATCH /api/integrations/connections/{id}` | Renames: `{ "name": "Work" }` |
| `DELETE /api/integrations/connections/{id}` | Removes it and its secret |
| `POST /api/integrations/connections/{id}/origins` | Lets a CalDAV account reach another origin its server named: `{ "origin": "https://p42-caldav.icloud.com" }`. 20 at most |
| `POST /api/integrations/connections/{id}/fetch` | The relay. Sends `url`, `method`, `headers`, `body` and `as` with the connection's secret, by the rules in [Plugin API](../plugins/#connections). Answers `status`, `headers`, and `text` or `base64`. `502` says why it was not sent. 120 a minute an account |
| `POST /api/integrations/{service}/start` | Begins for `github`, `google-calendar`, `google-drive` or `slack`: `id` and `address` to open, with a random `state` and PKCE challenge. `409` where no app is set up |
| `GET /api/integrations/starts/{id}` | `waiting`, `asking`, `connected` with `connection`, or `cancelled`, `failed` or `expired` with `message`. Ten minutes at most |
| `GET /api/integrations/{app}/callback` | Where GitHub, Google or Slack returns the browser, for `github`, `google` or `slack`. Used once by its `state`. Its page asks before anything is kept |
| `POST /api/integrations/slack-webhook/start` | Add to Slack, for a `workspace` whose webhooks the account manages. Asks for `incoming-webhook` alone, and asks before a Slack-format webhook is made |
| `GET /api/instance/integrations` | Instance admins: each app's `clientId`, whether it has a secret, `url` (GitHub), whether the environment pins it, `callback`. Never a secret |
| `PUT` and `DELETE /api/instance/integrations/{app}` | Sets (`clientId`, `secret`, GitHub `url`) or removes the app. `409` when the environment pins it |

One Google app connects both Google services, each with its own start and
scope. The relay reaches public addresses only, unless the admin sets
`NETHER_INTEGRATIONS_PRIVATE`, and logs nothing of what it sends or gets.
Adding and removing a connection are in the
[audit log](../admin/#audit-logs) as `integration.connected` and
`integration.disconnected`.
