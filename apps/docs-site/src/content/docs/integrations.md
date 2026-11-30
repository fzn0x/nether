---
title: Integrations
description: How to connect Nether to your other services, from calendars of ICS feeds, CalDAV accounts and Google Calendar, whose events show in your daily notes, to GitHub, Google Drive and Slack, whose links preview in your notes, with every secret kept in your system's keychain or sealed on your server.
---

Nether's integrations bring what you keep at other services into your
notes. The events of an ICS feed, of the calendars of a CalDAV account,
and of Google Calendar show beside a note and in your daily notes;
GitHub's issues and pull requests preview where you link them, and list
in a note; Google Docs, Sheets and Drive files preview where you link
them, and copy into a note; Slack's messages preview where you link
them, and clip into a note as a quote; and a workspace's changed notes
post to a Slack channel.

Each integration is a plugin that comes with Nether, off until you turn
it on in a vault. It reaches a service only through a **connection**:
your account there, which the app keeps and uses for it. No plugin ever
sees a connection's password, token or secret address.

## Connections

Open the settings from the **Settings** menu and choose
**Connections**. A connection is kept in one of two places:

- **On this device**, in the desktop app: each vault on this computer
  can use it; a vault's integrations are its own to turn on. Its secret
  is kept in your system's keychain: the Keychain on macOS, the
  Credential Manager on Windows, the Secret Service on Linux. It is never
  written to a file or a vault, and never syncs. **Remove** forgets a
  connection, and its secret leaves the keychain.
- **On your server**, as **On nether.example.org**: in the web app, and
  in the desktop app for a vault of a workspace there. It goes with your
  account to every device you sign in on. Its secret is sealed on the
  server, which alone uses it: a plugin's request goes to the server,
  which adds the secret and sends it on, so not even the app holds it.
  **Remove** forgets it there.

Both lists show in the desktop app for a vault of a workspace, and both
add the same kinds of connection. On a server, **Check and add** is the
server's: it reads the feed or asks the CalDAV server from where it is,
and an address on your own network works only where its admin allows it.
A server whose admin turned integrations off, or that keeps no secrets
without its key, says so.

### An ICS feed

Most calendars give a feed of their events in iCal format. In Google
Calendar, it is a calendar's **Secret address in iCal format**, in its
settings; in Outlook, a published calendar's ICS link; in Apple's iCloud,
a public calendar's link. Click **Add an ICS feed**:

- **Feed address**: the feed's address, starting with `https://` or
  `webcal://`. A feed's address is often its secret, so only its host
  shows once it is added, as "ICS feed at calendar.google.com."; the whole
  address is kept in the keychain.
- **Name**: what the calendar is called here, as "Work". The feed's host
  if you leave it empty.
- **The feed asks for a user name and password**: for the few feeds
  behind a password.

**Check and add** reads the feed first, and adds it only if it gives a
calendar. In the desktop app, an address on your own network may start
with `http://`; on a server, where its admin allows such addresses.

### A CalDAV account

A CalDAV account gives every calendar you keep at a server that speaks
CalDAV, and lets Nether read only what changed since it last read them.
Click **Add a CalDAV account**:

- **Server address**: the server's host, as `https://caldav.fastmail.com`
  or `https://caldav.icloud.com`, or where your calendars are on it, as
  Nextcloud's `https://cloud.example.org/remote.php/dav`. A server on
  your own network may start with `http://`.
- **Name**: what the account is called here, as "Home". The server's host
  if you leave it empty.
- **User name** and **App password**: most servers ask for a password
  made for one app, in your account's security settings, rather than your
  own. Make one for Nether there.

**Check and add** asks the server who you are, from its
`/.well-known/caldav` address when you typed its host alone, and adds the
account only if it answers as a CalDAV server does. A wrong password
says so. The password is kept in the keychain; the address shows, as
"CalDAV at https://caldav.fastmail.com/. As ada.".

Some servers keep your calendars at another host than the one you typed:
iCloud's are at a `pNN-caldav.icloud.com` host. The first time the
calendar reads such an account, Nether asks: "Let Home reach
p42-caldav.icloud.com?" Your user name and password go there too, so it
asks first, and **Don't allow** is chosen unless you choose **Allow**.
Allowed, the host is kept with the account, and its line in the tab says
"Also reaches p42-caldav.icloud.com.". Not allowed, the calendar says so,
and asks again when you click **Refresh**.

### Google

Google gives Nether no password nor token to paste: a Google account
connects by Google's own consent, in your browser. Each of Google's
services is its own connection, with its own consent: **Google
Calendar**, which Nether reads through Google's CalDAV, and **Google
Drive**, which it reads through Drive's API. Nether only reads, though
Google names the calendar's access "See, edit, share, and permanently
delete all the calendars": its CalDAV has no narrower one.

**On your server**, where its admin set up a Google app: click **Connect
Google Calendar through nether.example.org** or **Connect Google Drive
through nether.example.org** in the server's section of the tab. Your
browser opens Google, which asks whether to let the server's app read
for you. Then a page of your server asks: "Connect Google account
ada@example.org to ada@example.org on nether.example.org, for Google
Drive?" Click **Connect** only if you just asked for it in Nether, then
go back to the app. **Cancel**, or ten minutes with no answer, connects
nothing, and the server revokes Google's token. In the web app, this is
the only way.

**In the desktop app, on this device**, with your own Google client,
since Google gives people no tokens of their own:

1. In the [Google Cloud console](https://console.cloud.google.com/), make
   a project, and turn on the **Google Drive API** or the **CalDAV API**
   in its **APIs and services**.
2. On its **Google Auth platform** page, set up its app: **External** for
   a personal account, or **Internal** to keep it to your Google Workspace
   organization. An External app left in **Testing** ends its
   connections after 7 days: add yourself as a test user, then **Publish
   app**. Google may say the app is not verified; for your own use, you
   can go on past it.
3. Under **Clients**, make a client of the **Desktop app** type, and copy
   its client ID and client secret.
4. In Nether's Connections tab, click **Connect Google with your own
   client**, choose **Google Calendar** or **Google Drive**, paste the ID
   and the secret, and click **Connect with Google**. Your browser opens
   Google, which comes back to the app.

Nether checks the account at the service, and names the connection by
its email, as "Google Drive (ada@example.org)". The client's secret and
the token are kept in the keychain, and the app gets a new token itself
before one expires. **Remove** revokes the token at Google too.

## Calendar

Turn on **Calendar** in the **Plugins** tab of a vault's settings, under
**Integrations**. It asks for your ICS feeds, CalDAV calendars and
Google Calendar, and
to read and change the vault's notes, to add events to a note when you
ask.

**Beside a note**, the **Events** panel shows the day's events from every
feed and every calendar of your accounts: a daily note's day, or today
beside any other note. Each event
shows its time, its title and its place. **Add to the note** adds them to
the end of the note as a list any Markdown app reads:

```markdown
- All day: Release
- 09:00-09:30 Standup (Room 2)
```

**In a note**, a `calendar` code block shows the events of one day or
more. Type `/` and choose **Events**, or write it yourself:

````markdown
```calendar
day: 2026-11-17
days: 3
calendars: Work, Home
```
````

- `day`: the first day, as `2026-11-17`, or `today`. Without it, a daily
  note's block shows the note's day, so a daily note template can hold
  the block with nothing in it; any other note's shows today.
- `days`: how many days, from 1 to 31; 1 unless it says.
- `calendars`: the calendars it shows, by their names: a feed's name,
  a CalDAV account's for all its calendars, or one of the account's
  calendars by the name its server gives it. Every calendar unless it
  says.

In Obsidian, or with the plugin off, the block stays readable text.

A block shows the events of whoever opens the note: in a shared daily
note, each member sees their own calendars. Only **Add to the note**
writes events where others can read them.

### When calendars are read

Nothing is read until a block or the panel shows. Then a calendar is read
again when what was kept of it is older than the plugin's **Refresh
every** setting, 15 minutes unless you change it, and when you click
**Refresh** in the panel. A feed that has not changed sends nothing again.
A CalDAV account sends only the events that changed, were added or were
removed, where its server keeps sync tokens, as most do. The account's
calendars are looked for again once a day and on **Refresh**, so a
calendar you add at the server shows then.

The calendar keeps the events from a month back to a year ahead on this
computer, in the vault's index, outside its folder: it never syncs. A day
outside them is read when it is shown. Offline, the calendar shows what it
kept, and when it was read; a calendar that could not be read says why.

Recurring events, the occurrences moved or left out of them, and time
zones are read as the feed or the server writes them. Times show in
your computer's time zone.

## GitHub

### Connecting GitHub

**In the desktop app, on this device**: click **Add a GitHub token** in
the Connections tab and paste a personal access token. Make a
fine-grained one in GitHub's **Settings**, **Developer settings**, with
read-only access to **Issues**, **Pull requests** and **Metadata** of the
repositories you want: Nether only reads. For a GitHub Enterprise
Server, tick **On a GitHub Enterprise Server** and type its address, as
`https://github.example.org`. **Check and add** asks GitHub who the token
is, and names the connection by its login, as "GitHub (octocat)".

**On your server**, where its admin set up a GitHub app: click **Connect
with GitHub through nether.example.org** in the server's section of the
tab. Your browser opens GitHub, which asks whether to let the server's
app read for you. Then a page of your server asks: "Connect GitHub
account octocat to ada@example.org on nether.example.org?" Click
**Connect** only if you just asked for it in Nether, then go back to the
app, which shows the connection. **Cancel**, or ten minutes with no
answer, connects nothing, and the server revokes GitHub's token. In the
web app, this is the only way, and the server refreshes the token before
it expires. **Remove** revokes it at GitHub too.

Turn on **GitHub** in the **Plugins** tab of a vault's settings, under
**Integrations**.

### Previews of issues and pull requests

A link to an issue or a pull request alone on its line, as
`<https://github.com/fzn0x/nether/issues/1>`, shows as a card: its number
and title, its repository, whether it is open, closed, merged or a draft,
its author, labels, assignees and when it changed. Links to an
Enterprise Server's issues preview the same, through its connection. The
card is kept in the vault, outside its notes, and asked again when its
note opens, once an hour at most; offline, it shows what it kept.
**Copy into the note** adds a line any Markdown app reads to the end of
the note:

```markdown
- [fzn0x/nether#1](https://github.com/fzn0x/nether/issues/1) Crash on start (open)
```

### A github block

A `github` code block shows a repository's issues and pull requests, the
latest changed first, as a table, each number and title a link to its
page. Type `/` and choose **GitHub issues**, or write it yourself:

````markdown
```github
repo: fzn0x/nether
state: open
labels: bug
type: issues
limit: 20
```
````

- `repo`: the repository, as `owner/name`.
- `state`: `open`, `closed` or `all`; `open` unless it says. In the list,
  a merged pull request shows as closed.
- `labels`: the labels each must have, separated by commas.
- `type`: `issues`, `pulls` or `all`; `all` unless it says.
- `limit`: how many, from 1 to 100; 20 unless it says.
- `query`: GitHub's search syntax, in place of `repo`, as
  `is:open author:octocat`. GitHub allows 30 searches a minute.
- `host`: an Enterprise Server's host, for its repositories.

The block shows the issues of whoever opens the note, as their
connection reads them. Its last answer is kept on this device, and shown
with its time while GitHub cannot be read.

## Google Drive

Turn on **Google Drive** in the **Plugins** tab of a vault's settings,
under **Integrations**, once a Google Drive connection is added. It asks
for your Google Drive, and to read and change the vault's notes and
files, to copy into a note when you ask.

A link to a Google Doc, a Sheet, Slides or a Drive file alone on its
line, as `<https://docs.google.com/document/d/1aBc.../edit>`, shows as a
card: its name, its kind, its owner, when it changed, and a file's size.
It is read through the first of your Google Drive connections that may
read it. The card is kept in the vault, outside its notes, and asked
again when its note opens, once an hour at most; offline, it shows what
it kept.

**Copy into the note** puts a copy under the link, which stays above it:

- **A Doc**, as Markdown, as Google exports it.
- **A Sheet**, its first sheet as a table, its first row the heading; a
  sheet of more than 1,000 rows gives its first 1,000.
- **Any other file** of up to 20 MB, as a PDF or an image, into the
  vault's `attachments` folder, where the app puts the files you paste,
  embedded as `![[attachments/Report.pdf]]`.

Slides, forms, drawings and folders preview, and copy nothing. What was
copied is the note's, and does not follow the file at Google.

## Slack

### Connecting Slack

A Slack connection acts as you in one workspace, and reads the
conversations you are in. Nether only reads.

**On your server**, where its admin set up a Slack app: click **Connect
with Slack through nether.example.org** in the server's section of the
tab. Your browser opens Slack, where you pick the workspace and let the
server's app read for you. Then a page of your server asks: "Connect
Slack account ada at acme.slack.com to ada@example.org on
nether.example.org?" Click **Connect** only if you just asked for it in
Nether, then go back to the app. **Cancel**, or ten minutes with no
answer, connects nothing, and the server revokes Slack's token. In the
web app, this is the only way.

**In the desktop app, on this device**, with a Slack app of your own,
since Slack allows no app on your computer to sign in by itself:

1. At [api.slack.com/apps](https://api.slack.com/apps), click **Create
   New App**, **From scratch**, and choose your workspace.
2. Under **OAuth & Permissions**, in **User Token Scopes**, add
   `channels:history`, `groups:history`, `im:history`,
   `mpim:history`, `channels:read`, `groups:read` and `users:read`.
   Add no bot scopes.
3. Click **Install to Workspace**, and allow it. A workspace may need its
   admin's approval first.
4. Copy the **User OAuth Token**, which starts with `xoxp-`.
5. In Nether's Connections tab, click **Add a Slack token**, paste it,
   and click **Check and add**.

Nether asks Slack whom the token is, and names the connection by its
workspace, as "Slack (acme)". The token is kept in the keychain.
**Remove** forgets it; to end it at Slack too, remove the app from your
workspace there.

Turn on **Slack** in the **Plugins** tab of a vault's settings, under
**Integrations**. It asks for your Slack account, and to read and change
the vault's notes, to clip into a note when you ask.

### Previews and clips of messages

A link to a Slack message alone on its line, as Slack's **Copy link**
gives it, `<https://acme.slack.com/archives/C0123/p1763373720000100>`,
shows as a card: who wrote it, its channel, when, how many replies it
has, and the start of its text. It is read through your connection to
that workspace. The card is kept in the vault, outside its notes, and
asked again when its note opens, once an hour at most; offline, it shows
what it kept.

**Clip into the note** puts the message in the link's place, as a quote
any Markdown app reads, and Obsidian shows as a callout:

```markdown
> [!quote] Ada Lovelace in #launch, 2026-11-17 10:02
> We ship on **Friday**.
> [Open in Slack](https://acme.slack.com/archives/C0123/p1763373720000100)
```

**Clip the thread**, on a message that starts a thread or is in one,
puts the whole thread there instead, each reply under its author and
time, up to 1,000 messages. Slack's own marks become Markdown: bold,
italics, strikes, code, links, and the people and channels mentioned, by
their names. Times are in your computer's time zone. What was clipped is
the note's, and does not follow the message at Slack.

### Notifications in a Slack channel

A workspace on a server can post to a Slack channel when its notes are
made, changed or removed. It is the server that posts, once for the whole
workspace, not anyone's app. A workspace's owners and admins set it up in
**Workspace webhooks**, in the **Sync** menu:

- **Add to Slack**, where the server's admin set up a Slack app: Slack
  opens in your browser, where you pick a channel. A page of your server
  then asks: "Post the notes changed in Team on nether.example.org to
  #launch, in Slack workspace Acme?" **Add** makes the webhook.
- **Or with your own Slack app**: at
  [api.slack.com/apps](https://api.slack.com/apps), turn on its
  **Incoming Webhooks**, and **Add New Webhook to Workspace** for the
  channel. Paste its address in **Add a webhook**, with **Sends** set to
  **A line of text, to Slack or Mattermost**. A Mattermost incoming
  webhook's address works the same, for a server with no internet.

Each post is a line, as "Launch plan was changed, in Projects, in Acme",
with a link to your server's web app. It holds a note's title and folder,
never what the note says. **Folder** keeps a webhook to one folder's
notes, as `Projects/Launch`; a note removed is told by the folder it was
last in. A burst of changes to a note posts once, and each webhook tells
only of the notes its maker can open, as every
[webhook](../api/#webhooks) does. The list shows a Slack address without
its last part, which is its secret.

## Where integrations run

Integrations run in the [sandbox](../plugins/#the-sandbox), apart from
the app, as a plugin from a vault does: what a feed or a server says
cannot reach the app, and what the plugin draws is cleaned before it
shows. Each one on costs a few megabytes while you use it, and nothing
while it is off.

In the web app, integrations use the connections kept on its server,
and a plugin that runs apart starts only while the server answers. The
mobile apps have no integrations yet.
