---
title: Integrations
description: Show calendars, GitHub, Google Drive and Slack inside your notes.
---

Integrations bring other services into your notes. Calendar events show
beside a note and in daily notes. GitHub, Google Drive and Slack links
preview as cards and copy or clip into a note. A workspace can post its
changed notes to a Slack channel.

Each integration is a plugin that comes with Nether, off until you turn it
on. It reaches a service only through a **connection**, your account
there. No plugin ever sees a connection's password, token or secret
address.

## Add a connection

Choose **Settings**, then **Connections**. A connection lives in one of
two places:

- **On this device**, in the desktop app. Every vault on this computer
  can use it. The secret goes to your system's keychain, never to a file
  or a vault, and never syncs.
- **On your server**, shown as **On nether.example.org**, in the web app
  and in the desktop app for a workspace vault. It follows your account
  to every device. The server seals the secret and adds it to requests
  itself, so not even the app holds it.

**Remove** forgets a connection. On a server, **Check and add** runs from
the server, and an address on your own network works only where its admin
allows it. The tab says when integrations are off on a server or it has no
secret key.

### An ICS feed

In Google Calendar, use a calendar's **Secret address in iCal format**.
Outlook and iCloud give a published or public calendar's link.

1. Click **Add an ICS feed**.
2. Fill in **Feed address**, starting with `https://` or `webcal://`,
   and **Name**, such as "Work". Tick **The feed asks for a user name and
   password** for the few feeds behind one.
3. Click **Check and add**.

The address is often a secret, so only its host shows once added. On your
own network the desktop app accepts `http://`, and a server does where
its admin allows.

### A CalDAV account

1. Click **Add a CalDAV account**.
2. Fill in:
   - **Server address**: a host such as `https://caldav.fastmail.com` or
     `https://caldav.icloud.com`, or Nextcloud's
     `https://cloud.example.org/remote.php/dav`.
   - **Name**: such as "Home".
   - **User name** and **App password**: most servers want a password
     made for one app, in your account's security settings.
3. Click **Check and add**. A wrong password says so.

Some servers keep calendars at another host, such as iCloud's
`pNN-caldav.icloud.com`. Nether asks "Let Home reach
p42-caldav.icloud.com?" because your password goes there too. **Don't
allow** is the default. If you choose **Allow**, the host is kept with the
account. Otherwise the calendar asks again on **Refresh**.

### Google

A Google account connects by Google's own consent in your browser. Google
Calendar and Google Drive are separate connections. Nether only reads,
though Google names the calendar access "See, edit, share, and permanently
delete all the calendars". Its CalDAV has no narrower one.

**On your server**, where an admin set up a Google app:

1. Click **Connect Google Calendar through nether.example.org** or
   **Connect Google Drive through nether.example.org**.
2. Allow it at Google.
3. On your server's page, click **Connect** only if you just asked for it.

**Cancel**, or ten minutes with no answer, connects nothing. The web app
has only this way.

**In the desktop app**, with your own Google client:

1. In the [Google Cloud console](https://console.cloud.google.com/), make
   a project and turn on the **Google Drive API** or **CalDAV API**.
2. On **Google Auth platform**, set up the app: **External**, or
   **Internal** for a Google Workspace organization. An External app in
   **Testing** ends connections after 7 days. Add yourself as a test user,
   then **Publish app**.
3. Under **Clients**, make a **Desktop app** client and copy its ID and
   secret.
4. In Connections, click **Connect Google with your own client**, choose
   **Google Calendar** or **Google Drive**, paste both, and click
   **Connect with Google**.

**Remove** revokes the token at Google.

## Calendar

Turn on **Calendar** in the **Plugins** tab of the vault's settings, under
**Integrations**. It asks to read your calendars and change the vault's
notes, to add events when you ask.

The **Events** panel beside a note shows that day's events, a daily note's
day or today. **Add to the note** appends them as a list:

```markdown
- All day: Release
- 09:00-09:30 Standup (Room 2)
```

A `calendar` code block shows events in a note. Type `/` and choose
**Events**, or write it:

````markdown
```calendar
day: 2026-11-17
days: 3
calendars: Work, Home
```
````

- `day`: the first day, or `today`. Without it, a daily note shows its
  own day, so a daily note template can hold an empty block. Other notes
  show today.
- `days`: 1 to 31, default 1.
- `calendars`: names of feeds, CalDAV accounts, or one calendar of an
  account by its server's name. Every calendar by default.

A block shows the events of whoever opens the note. Only **Add to the
note** writes events where others can read them.

### When calendars are read

- Nothing is read until a block or the panel shows.
- A calendar is read again when its kept copy is older than **Refresh
  every**, 15 minutes by default, and on **Refresh** in the panel.
- Nether keeps events from a month back to a year ahead in the vault's
  index on this computer. It never syncs. Offline, the calendar shows
  what it kept and when it was read.
- Times show in your computer's time zone.

## GitHub

### Connect GitHub

**In the desktop app**:

1. In GitHub's **Settings**, **Developer settings**, make a fine-grained
   token with read-only access to **Issues**, **Pull requests** and
   **Metadata** of your repositories.
2. In Connections, click **Add a GitHub token** and paste it. For an
   Enterprise Server, tick **On a GitHub Enterprise Server** and type its
   address, such as `https://github.example.org`.
3. Click **Check and add**.

**On your server**, where an admin set up a GitHub app: click **Connect
with GitHub through nether.example.org**, allow it, then click **Connect**
on your server's page only if you just asked. **Cancel**, or ten minutes
with no answer, connects nothing. The web app has only this way.

Then turn on **GitHub** in the **Plugins** tab, under **Integrations**.

### Preview issues and pull requests

A link alone on its line, as `<https://github.com/fzn0x/nether/issues/1>`,
shows as a card: number, title, repository, state, author, labels,
assignees and when it changed. Cards refresh when the note opens, once an
hour at most, and show what they kept offline. **Copy into the note** adds
a line any Markdown app reads:

```markdown
- [fzn0x/nether#1](https://github.com/fzn0x/nether/issues/1) Crash on start (open)
```

### List issues in a note

A `github` code block shows a repository's issues and pull requests as a
table. Type `/` and choose **GitHub issues**, or write it:

````markdown
```github
repo: fzn0x/nether
state: open
labels: bug
type: issues
limit: 20
```
````

- `repo`: `owner/name`.
- `state`: `open`, `closed` or `all`. Default `open`.
- `labels`: labels each must have, separated by commas.
- `type`: `issues`, `pulls` or `all`. Default `all`.
- `limit`: 1 to 100, default 20.
- `query`: GitHub's search syntax in place of `repo`, as
  `is:open author:octocat`. GitHub allows 30 searches a minute.
- `host`: an Enterprise Server's host.

The block shows the issues of whoever opens the note, through their
connection.

### Import issues as a database

Click **Import as database** below the block's table. Nether shows the
rows it would make or change. Click **Import** to write them.

- The database is a note at the top of the vault, named for the block, as
  `fzn0x nether issues`. Each issue or pull request is a note in a folder
  beside it, up to the block's `limit`.
- A row has the number, type, state, repository, author, labels,
  assignees, the day it last changed and the link. Its text is the
  description, with `#123` and `owner/repo#123` made links.
- Import the same block again to update it. Rows are found by their link.
  GitHub's fields refresh. Your text and your own properties stay. New
  issues become new rows, and rows GitHub no longer lists stay.
- The button shows only when the table comes from GitHub, not from what
  was kept for offline.

## Google Drive

Add a Google Drive connection, then turn on **Google Drive** in the
**Plugins** tab, under **Integrations**. It asks to read your Drive and
change the vault's notes and files, to copy into a note when you ask.

A link to a Google Doc, Sheet, Slides or Drive file alone on its line
shows as a card with its name, kind, owner, date and size. **Copy into the
note** puts a copy under the link:

- **A Doc**: Markdown.
- **A Sheet**: its first sheet as a table, up to 1,000 rows.
- **Any other file** up to 20 MB: saved in `attachments` and embedded, as
  `![[attachments/Report.pdf]]`.

Slides, forms, drawings and folders preview but copy nothing. A copy does
not follow the file at Google.

## Slack

### Connect Slack

A Slack connection acts as you in one workspace and reads your
conversations. Nether only reads.

**On your server**, where an admin set up a Slack app: click **Connect
with Slack through nether.example.org**, pick the workspace and allow it,
then click **Connect** on your server's page only if you just asked.
**Cancel**, or ten minutes with no answer, connects nothing. The web app
has only this way.

**In the desktop app**, with a Slack app of your own:

1. At [api.slack.com/apps](https://api.slack.com/apps), click **Create
   New App**, **From scratch**, and choose your workspace.
2. Under **OAuth & Permissions**, in **User Token Scopes**, add
   `channels:history`, `groups:history`, `im:history`, `mpim:history`,
   `channels:read`, `groups:read` and `users:read`. Add no bot scopes.
3. Click **Install to Workspace**. A workspace may need its admin's
   approval first.
4. Copy the **User OAuth Token**, which starts with `xoxp-`.
5. In Connections, click **Add a Slack token**, paste it, and click
   **Check and add**.

**Remove** forgets the token. To end it at Slack too, remove the app from
your workspace there. Then turn on **Slack** in the **Plugins** tab, under
**Integrations**. It asks to change the vault's notes, to clip when you
ask.

### Preview and clip messages

A Slack message link alone on its line, as **Copy link** gives it, shows
as a card with author, channel, time, reply count and the start of its
text. **Clip into the note** replaces the link with a quote that Obsidian
shows as a callout:

```markdown
> [!quote] Ada Lovelace in #launch, 2026-11-17 10:02
> We ship on **Friday**.
> [Open in Slack](https://acme.slack.com/archives/C0123/p1763373720000100)
```

**Clip the thread**, on a message in a thread, clips up to 1,000 messages,
each reply under its author and time. A clip does not follow the message.

### Post changed notes to a channel

A workspace on a server can post to a Slack channel when notes are made,
changed or removed. The server posts, once for the workspace. Owners and
admins set it up in **Workspace webhooks**, in the **Sync** menu:

- **Add to Slack**, where an admin set up a Slack app: pick a channel,
  then click **Add** on your server's page.
- **Or with your own Slack app**: turn on **Incoming Webhooks** at
  [api.slack.com/apps](https://api.slack.com/apps) and **Add New Webhook
  to Workspace**. Paste the address in **Add a webhook**, with **Sends**
  set to **A line of text, to Slack or Mattermost**. A Mattermost
  incoming webhook works the same, for a server with no internet.

Each post is a line linking to your server's web app. It holds a note's
title and folder, never its text. **Folder** limits a webhook to one
folder, as `Projects/Launch`. A burst of changes to a note posts once, and
each webhook tells only of notes its maker can open, as every
[webhook](../api/#webhooks) does.

## Set up the apps as an admin

An admin registers the GitHub, Google and Slack apps that server
connections use, in the [admin console](../admin/) or with environment
variables listed in [Self-hosting](../self-hosting/).

## Good to know

- Integrations run in the sandbox of [Plugin API](../plugins/), apart from
  the app. Each costs a few megabytes while on, nothing while off.
- In the web app, integrations use the connections on its server.
- The mobile apps have no integrations yet.
