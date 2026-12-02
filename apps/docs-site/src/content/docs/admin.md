---
title: Admin console
description: Turn on enterprise features and manage sign-in, accounts, policies and logs.
---

The admin console manages your server. Every feature is free, off until
you turn it on, with no license key, seat limit or report to anyone, and
works air-gapped.

Open `https://<your server>/admin` as an instance admin. The account that
set the server up is one. In the desktop app, choose **Admin console of**
beside the account in **Servers and signing in**. It opens in your
browser, so sign in to the web app there first.

## Features

**Features** lists each enterprise feature with a switch. A change reaches
every node within a few seconds, with no restart. A feature set by the
environment shows **Set by** its variable and no switch. A feature missing
from your build shows **Not in this server's build of Nether yet.**
Before it turns off advanced permissions, **Features** says how many
members hold custom roles and group grants, and asks.

**Nodes** lists nodes that wrote a heartbeat in the last two minutes, with
name, version and start time. Advanced permissions will not turn on while
a node runs an older version. **High availability** has no switch: set
`NETHER_ENTERPRISE_HA=on` on every node. See
[Kubernetes](../kubernetes/#high-availability).

### Settings in the environment

Each variable fixes its setting and removes its console control. Unset,
the console decides. The full list is in
[Self-hosting](../self-hosting/#settings).

| Variable | Fixes |
| --- | --- |
| `NETHER_ENTERPRISE_AUDIT`, `_SSO`, `_SCIM`, `_POLICIES`, `_PERMISSIONS`, `_ADMIN` | A feature, `on` or `off` |
| `NETHER_SESSION_IDLE_DAYS`, `NETHER_SESSION_LIFETIME_DAYS` | Session lengths |
| `NETHER_SIGN_IN_TRIES_ACCOUNT`, `NETHER_SIGN_IN_TRIES_ADDRESS`, `NETHER_SIGN_IN_EMAIL_CODES` | Sign-in limits and email codes |
| `NETHER_OIDC_ISSUER` | The server's own OpenID Connect provider, shown as set by it |
| `NETHER_SSO_ENFORCE=off` | Turns the required-sign-in lock off |
| `NETHER_AI_ENDPOINTS` | The approved AI addresses, comma-separated |
| `NETHER_AUDIT_RETENTION_DAYS` | Days the audit log keeps events |
| `NETHER_AUDIT_SYSLOG`, `_SYSLOG_CA`, `_SYSLOG_FINGERPRINT`, `_SYSLOG_CERT`, `_SYSLOG_KEY` | A syslog destination: `siem.example.org:6514`, a PEM CA file, a SHA-256 fingerprint, the client certificate and key files |
| `NETHER_AUDIT_WEBHOOK`, `NETHER_AUDIT_WEBHOOK_SECRET` | A webhook destination and its `whsec_` secret: `whsec_` and 32 random bytes in base64 |
| `NETHER_GITHUB_CLIENT_ID`, `_CLIENT_SECRET`, `NETHER_GITHUB_URL` | The GitHub app |
| `NETHER_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET` | The Google app |
| `NETHER_SLACK_CLIENT_ID`, `_CLIENT_SECRET` | The Slack app |
| `NETHER_NODE_NAME` | The node's name in **Nodes** |

An audit destination set wrong stops the server at startup, naming the
variable. A pinned destination sends events from then on.

## Integrations

**Integrations** sets your organization's GitHub, Google and Slack apps.
It needs `NETHER_PUBLIC_URL` and `NETHER_SECRET_KEY`. Each app shows a
**Callback address**. The secret is never shown again. **Remove** stops
new connections and leaves existing ones. Changes are in the audit log as
`integration.app_changed`, never the secret.

### GitHub

1. Register a **GitHub App**. Give **Issues**, **Pull requests** and
   **Metadata** read-only access and nothing else. Or register an OAuth
   App, which needs the `repo` scope and permits writes Nether never
   makes.
2. Set its callback URL to
   `https://nether.example.org/api/integrations/github/callback`.
3. In the console, enter **Client ID**, **Client secret** and **GitHub's
   address**: `https://github.com`, or your GitHub Enterprise Server's.
   `NETHER_INTEGRATIONS_PRIVATE` lets it be on your network.

GitHub App tokens expire after eight hours and the server refreshes them.

### Google

One app serves Calendar and Drive. In the
[Google Cloud console](https://console.cloud.google.com/):

1. In **APIs and services**, turn on the **Google Drive API** and the
   **CalDAV API**.
2. On **Google Auth platform**, make the app **Internal**, or publish it.
   An External app in **Testing** ends connections after 7 days.
3. Under **Data access**, add `https://www.googleapis.com/auth/drive.readonly`
   and `https://www.googleapis.com/auth/calendar`, each with `openid` and
   `email`.
4. Under **Clients**, make a **Web application** client. Set its
   authorized redirect URI to
   `https://nether.example.org/api/integrations/google/callback`.
5. In the console, enter **Client ID** and **Client secret**.

### Slack

1. At [api.slack.com/apps](https://api.slack.com/apps), create an app
   **From scratch**.
2. Under **OAuth & Permissions**, add
   `https://nether.example.org/api/integrations/slack/callback` to
   **Redirect URLs**.
3. In **User Token Scopes**, add `channels:history`, `groups:history`,
   `im:history`, `mpim:history`, `channels:read`, `groups:read` and
   `users:read`. Add no bot scopes.
4. Optional: turn on **Token rotation** (tokens last twelve hours) and,
   for members in several Slack workspaces, **Manage Distribution**.
5. For **Add to Slack**, turn on **Incoming Webhooks**. Nether asks for the
   `incoming-webhook` bot scope alone, and keeps only the address Slack
   gives.
6. In the console, enter **Client ID** and **Client Secret** from **Basic
   Information**.

## Usage and workspaces

With **The console's usage, workspaces and security pages** on, **Usage**
counts when you open it or choose **Count again**: **Accounts** and those
**signed in during the last 30 days**, **Workspaces** and how many are
end-to-end encrypted, **Notes the server can read** (not encrypted
workspaces'), **Attachments** and their size, and **The server's
version**.

**Workspaces** lists workspaces 50 at a time; **More** shows the next 50.
Type part of a workspace's name, or a member's name or email, and choose
**Find**. Each shows its name, **End-to-end encrypted**, **No active
owner**, **Owners** (**(deactivated)** when so), **Members**, **Notes**
(**Encrypted** when so), **Size** and **Last change**. **Only those with no
active owner** lists those alone. The console never shows a note's title
or text.

To give a workspace a new owner:

1. Choose the workspace's name to see members: name, email, role, join day
   and **Deactivated**.
2. Set a member's **Role**: owner, admin, member, guest, or a custom role
   with advanced permissions on.

A workspace keeps one active owner, so name a new owner before changing
the last. The console does not add or remove members.

## Security

**Security** sets sign-in rules. Choose **Save**. They reach every node
within a few seconds.

| Setting | Default | Range |
| --- | --- | --- |
| **Days a session lasts unused** | 30 | 1 to 365 |
| **Days a session lasts, however much it is used** | 90 | 1 to 3650 |
| **Sign-in tries per account, in 15 minutes** | 10 | 3 to 100 |
| **Sign-in tries per address, in 5 minutes** | 30 | 5 to 1000 |
| **Sign in with a code by email** | on | on or off |

Shorter sessions end at their next request. After the account limit,
signing in to that account waits. The address limit counts passwords and
codes alike. Codes go out only when the server can send email.
**Ways to sign in now** lists what the server offers.

## Single sign-on

With **Single sign-on** on, the **Single sign-on** page adds SAML 2.0 or
OpenID Connect providers. Apps show each by name, as **Sign in with Corp
SSO**. You bring your own Okta, Microsoft Entra ID, Keycloak or other
tenant. It needs `NETHER_PUBLIC_URL` and `NETHER_SECRET_KEY`. Report how
it went in the
[identity provider report](https://github.com/fzn0x/nether/issues/new?template=provider_report.yml).

### Add a provider

Choose **Add a provider** and fill in:

| Field | Value |
| --- | --- |
| **Short name** | Lowercase letters, digits and hyphens, as `corp`. Part of the addresses; never changes |
| **Name** | The sign-in button's text |
| **Email domains** | One a line. A domain belongs to one provider |
| **Make an account on a first sign-in at these domains** | On: the provider's people get accounts. Off: they need an account or invitation |

For **SAML 2.0**, give the provider's metadata address, which the server
rereads daily, or paste the metadata. Open **What to give the provider**:

| The provider asks for | Give it |
| --- | --- |
| Entity ID, audience or SP issuer | **Entity ID**: `https://<your server>/api/sso/corp/saml/metadata` |
| Assertion Consumer Service, reply or single sign-on URL | **Assertion Consumer Service address**: `https://<your server>/api/sso/corp/saml/acs` |
| Metadata | **Nether's metadata**, the entity ID's address |
| A certificate | **Nether's certificate** |

The provider must sign assertions and send the email as `email` or its
usual names, with a stable NameID. For a transient NameID, name a stable
attribute under **Attributes**. **Require encrypted assertions** refuses
answers not encrypted to Nether's certificate. Open Nether's sign-in from
the provider's app tile, never an answer of its own.

**Keycloak, SAML**

1. Make a SAML client whose client ID is Nether's entity ID.
2. Turn on **Sign assertions**. Add Nether's address as a valid redirect
   URI.
3. Under **Keys**, give it Nether's certificate.

**Okta, SAML**

1. Make a SAML app integration.
2. Single sign-on URL: the Assertion Consumer Service address. Audience:
   the entity ID.
3. Set **Assertion Signature** to signed. Add an `email` attribute
   statement.
4. Give Nether the metadata's address.

**Microsoft Entra ID, SAML**

1. Make an enterprise application with SAML single sign-on.
2. Identifier: the entity ID. Reply URL: the Assertion Consumer Service
   address.
3. Give Nether its **App Federation Metadata Url**.
4. Under **Attributes**, name
   `http://schemas.microsoft.com/identity/claims/objectidentifier`.

For **OpenID Connect**, give **Issuer**, **Client ID** and **Client
secret** (none for a public client). Register the **Redirect address**:
`https://<your server>/api/sso/corp/oidc/callback`. An issuer for all
tenants, as Entra ID's `common`, is refused.

**Okta, OpenID Connect**

1. Make an OIDC web app integration.
2. Sign-in redirect URI: the redirect address.
3. Give Nether the issuer, `https://<your org>.okta.com`, and the client's
   ID and secret.

**Microsoft Entra ID, OpenID Connect**

1. Register an application. Web redirect URI: the redirect address.
2. Add a client secret and the `email` optional claim. Entra ID does not
   say whether an address is verified, so Nether trusts one only at the
   provider's domains.
3. Issuer: `https://login.microsoftonline.com/<your tenant ID>/v2.0`.

### Who signs in

A provider's first sign-in finds the account by email when it is at one of
the provider's domains or, for OpenID Connect, verified. After that, the
account is found by who the provider says it is. An address at another
domain links nothing through SAML.

### Require single sign-on

To require one provider, change it and turn on **Require it: accounts at
these domains sign in through it alone**. Under **What single sign-on
requires**:

- **Everyone signs in through a provider**: accounts at a provider's
  domains use it. Others use any provider they are linked to, including
  `NETHER_OIDC_ISSUER`.
- **Instance admins too**: off by default, so an admin can still sign in
  with a password or code to fix a provider. The page warns when no admin
  has a password and the server sends no codes.

A covered account cannot sign in with a password or code, or set a
password. A provider sign-in in the last ten minutes lets it end sessions
or make a token. Its sessions and tokens that began another way end on
save. The page refuses a change that ends your own session.

The apps ask for the email and go to its provider. Under **Everyone**,
they show the password and code only behind **Sign in as an instance
admin**. Answers do not say whether an account exists.

**If a provider breaks**, set `NETHER_SSO_ENFORCE=off` and restart. Other
ways in return until you unset it. `NETHER_ENTERPRISE_SSO=off` turns single
sign-on off.

## Provisioning

With **Provisioning** on, **Directories** adds sources that make, change,
deactivate and remove accounts: SCIM 2.0 from Okta or Entra ID, or an LDAP
directory the server reads, as Active Directory or OpenLDAP. SCIM needs
`NETHER_PUBLIC_URL`. LDAP needs `NETHER_SECRET_KEY`. Report how it went in
the identity provider report above.

### Add a directory

Choose **Add a directory** and fill in:

| Field | Value |
| --- | --- |
| **Short name** | Lowercase letters, digits and hyphens, as `okta`. Never changes |
| **Name** | What the console and audit log call it |
| **Email domains** | One a line. A domain belongs to one directory |
| **Make accounts at other domains too** | Off by default. For guests and contractors |

Choose **Make a token**. It lasts a year, or up to two years, and is shown
once. The page shows its last characters and end date and warns a month
before; the server logs a warning daily in the last week. **Make a new
token** replaces it, **Revoke the token** ends it. It works at its own
directory's address only. Give the directory its **SCIM address**,
`https://<your server>/api/scim/okta/v2`, and the token as a bearer token.

**Okta**

1. In your app integration, turn on SCIM provisioning.
2. Base URL: the SCIM address. Unique identifier: `userName`. HTTP header:
   the token as a bearer token.
3. Turn on pushing new users, profile updates and deactivating users.

**Microsoft Entra ID**

1. In your enterprise application, set provisioning to automatic.
2. Tenant URL: the SCIM address. **Secret Token**: the token.
3. Choose **Test Connection**. Both request forms work, with or without
   `aadOptscim062020`.

### What a directory does

- **Makes accounts** at its domains, with no password. People sign in by
  single sign-on, the server's OpenID Connect provider or an email code.
- **Takes over** an account at its domains that no other directory
  manages. It keeps its password, workspaces and sign-ins.
- **Deactivates** when the person is unassigned or disabled: sign-in,
  sessions and API tokens end. Workspaces and roles return on
  reactivation.
- **Removes**, as Entra ID does 30 days after a soft delete: the account is
  deactivated, leaves every workspace and stays as a record. On a
  workspace's legal hold it stays in it and Entra ID retries. Okta only
  deactivates.
- **Never deactivates the last active instance admin.**

Only name, addresses and active state are kept. Microsoft's SCIM
validator reports other attributes missing. That is expected. **Removing
a directory** leaves its accounts, managed by none.

### Groups

Directories push groups: Okta by group push, Entra ID by assigned groups.
Open **Groups and their places** under a directory.

1. **Give a place**: choose a workspace and a role, owner, admin or
   member, or a custom role starting from admin or member. A group never
   makes a guest.
2. **Take away** removes the place.

A member keeps the higher of their own role and their groups' roles.
Someone only a group placed leaves the workspace when it loses the place.
Owners may raise a member above their groups, which makes the role their
own; they cannot lower or remove a group-given one. People placed in an
encrypted workspace wait for a member online to give them its key.
**Removing a directory** keeps places as members' own roles.

### Read an LDAP directory

1. Choose **Add a directory**, then **LDAP**, and pick the **Active
   Directory** or **OpenLDAP** preset.
2. Fill in the fields below, then **Test the connection**.
3. **Preview the first run**, which changes nothing.
4. **Apply it**. It then runs on schedule; **Sync now** runs it at once.

| Field | Value |
| --- | --- |
| **LDAP address** | `ldaps://host`, or `ldap://host` to start TLS. Plain LDAP is refused |
| Certificate | System authorities, a PEM authority you paste, or a pinned SHA-256 fingerprint. The name is checked unless pinned. No way to skip |
| **Bind DN**, **Bind password** | An account that reads people and groups only. Sealed with `NETHER_SECRET_KEY`; a new address or bind DN asks again |
| **People's** and **Groups' base DN and filter** | Where to read. Narrow groups, as `(&(objectClass=group)(cn=nether-*))` |
| **Stable ID**, **userName**, **Email address**, **Name**, **Group's name** | The attribute for each |
| **Who is in a group** | Each person's `memberOf` by default, or a group's `member`, `uniqueMember` or `memberUid` |
| **Runs** | Hourly by default; every 15 minutes to once a day |
| **Hold back a run that deactivates more than** | 10 percent of active accounts unless changed |

A directory on your network needs `NETHER_LDAP_PRIVATE`, as `10.0.0.5` or
`10.0.0.0/8`.

A run reads everything first and gives up on any error, changing nothing:
a refused bind, a failed page, a size or time limit, a referral, or a
group whose members come in ranges. It knows people by the stable ID, so a
renamed entry stays one account. Someone no longer read is deactivated and
leaves the groups, and returns when read again. LDAP never removes an
account. A person with no address, at a domain the directory does not
speak for, or with a duplicate userName is skipped and named. A run that
would deactivate more than its share and more than five is held back:
**Run anyway** applies it once. One node reads a directory at a time. The
audit log records **Directory synced**. Nether never checks a directory
password: people sign in by single sign-on or email code.

**Active Directory**

1. **LDAP address**: a domain controller, `ldaps://dc1.corp.example`. Paste
   your enterprise authority's certificate.
2. **Bind DN**: `CN=Nether,OU=Service Accounts,DC=corp,DC=example`.
3. **People's base DN**: an organizational unit, as
   `OU=People,DC=corp,DC=example`, not the domain root, which sends
   referrals.
4. Keep the preset. It reads
   `(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))`,
   so disabling someone deactivates them, with `objectGUID` as the ID,
   `userPrincipalName` as userName and `memberOf` for membership. Pages
   hold 500 entries.
5. Keep membership on `memberOf`. Windows sends `member` past 1,500 values
   in ranges, and a run stops at such a group, naming it.

CI reads Samba, which sends large `member` lists whole and caps no page.
Report what differs on Windows.

**OpenLDAP**

1. **LDAP address**: `ldaps://ldap.corp.example`, or `ldap://` with
   StartTLS. Paste the signing authority.
2. **Bind DN**: `cn=nether,ou=services,dc=corp,dc=example`, allowed to read
   people and groups.
3. Keep the preset: `(objectClass=inetOrgPerson)` and
   `(objectClass=groupOfNames)`, `entryUUID` as ID, `uid` as userName,
   `memberOf` from the `memberof` overlay. Without the overlay, choose each
   group's `member`.
4. Allow paged searches past the size limit, as
   `sizelimit size.prtotal=unlimited`, or a run stops at the limit.

## AI endpoints

With **Data policies** on, **AI endpoints** lists the addresses every app
may send AI requests to, for every workspace.

1. Type approved addresses, one a line, as `https://llm.example.com/v1`.
2. Choose **Save**.

While the list has entries, apps use only a provider at one of these
addresses or under one: `https://llm.example.com/v1` allows
`https://llm.example.com/v1/team`, not `/v2`. People see the approved
addresses in their AI tab. The server refuses to keep or relay to any
other provider for the web app. An empty list, or **Data policies** off,
locks nothing. The lock cannot stop another program from reading vault
files, or an app older than this lock. Use network rules for that.

## Data policies

With **Data policies** on, set a policy for **Every workspace**, or pick a
workspace under **Set a workspace apart** and choose **Set apart**.
**Use every workspace's** puts it back. Each form saves on its own.

| Setting | What it does |
| --- | --- |
| Share links | **Open at any level**, **View only**, or **Off**. View only: new links only view, and visitors reconnect to view. Off: no new link, and links tell visitors policy stops them; they open again when allowed |
| Serve published sites | Off: sites answer as not published, on your address and their domains; they return when allowed |
| Allow export | Off: the [public API](../api/) refuses a note's Markdown, a database's rows and a workspace search with 403. Lists of names and paths, and writes, go on |
| Keep history, in days | 1 to 3650; empty for `NETHER_HISTORY_DAYS` |
| Keep the apps' trash, in days | 1 to 3650; empty for each vault's own |
| Legal hold | Nothing of the workspace is deleted for good. The server keeps every earlier state of its notes, and the audit log purges nothing while any workspace is on hold. People keep writing, moving and deleting notes |

Policies only narrow what owners set. A change holds at once on the server
you saved on and within five seconds on others. Turning **Data policies**
off keeps your settings. Setting and lifting hold and every change are in
the audit log.

Apps keep to policy: no export from a linked vault with export off, only
view links when links may only view, trash kept for the policy's days, and
no **Delete for good** or **Empty trash** on hold. Apps hold the last
answer when the server is unreachable. A desktop vault's files are on the
person's device, so use device management to protect them.

## Roles

Every member has a role. Each role is ten settings:

| Setting | Owner | Admin | Member | Guest |
| --- | --- | --- | --- | --- |
| General | Full access | Full access | Full access | Not opened |
| At most | Full access | Full access | Full access | Full access |
| Teamspaces | Makes and joins | Makes and joins | Makes and joins | None |
| Has a private space | Yes | Yes | Yes | No |
| Members | Manages members and guests | Manages members and guests | Sees who is here | Sees no one |
| Invites guests to pages | Yes | Yes | Yes | Yes |
| Makes share links | Yes | Yes | Yes | Yes |
| Publishes sites | Yes | Yes | Yes | Yes |
| Exports notes | Yes | Yes | Yes | Yes |
| Changes workspace settings, sites and webhooks | Yes | Yes | No | No |

**General** is the level General opens at. **At most** is the highest
level anything opens at: at edit a role changes notes and manages no
space; at comment or view it only comments or reads. Its private space
stays at full access. **Members** is seeing who is here, inviting members
and admins, or also changing and removing members and guests. Guests,
links and publishing also need full access to the page. Owners alone make
custom roles, give the owner role, and change or remove owners and admins.

### Advanced permissions

Custom roles, group grants and domain-limited sharing need **Advanced
permissions**. Turned off, each custom role acts as its base and is kept.

To make a custom role, as an owner:

1. Open **Workspace members**, then **Roles**, then **New role**.
2. Name it: 1 to 60 characters, not another role's name. A workspace has
   30 at most.
3. Choose what it **Starts from**: admin, member or guest.
4. Change any of the ten settings. General goes no higher than At most.
   Below full access a role makes no teamspaces, invites no guests, makes
   no share links and publishes nothing.
5. Choose **Make the role**.

**Change** edits a role for everyone who holds it, at once. **Delete**
works only when no one holds it: the server says how many members, group
places or invitations do. A change that leaves a teamspace or restricted
page with no one at full access is refused.

Give custom roles, shown as **Viewer (Member)** with the base in brackets,
in **Workspace members**, in invitations, on the console's **Workspaces**
page, and to a directory group under **Groups and their places**. Only an
owner gives a role above their own or changes their own. Someone in
groups and the workspace holds the most of each setting. Older apps show
the base's name and the server refuses what the custom role takes away.

### Groups on teamspaces and pages

Anyone with full access can grant a teamspace or page to a group in
**Workspace members**, **Share this page** or **Spaces**: a workspace's
own groups, or directory groups placed in it or offered to it. A grant
reaches members in the workspace who may open the place. A group's full
access does not count toward a teamspace or restricted page keeping a
person with full access. Taking a directory group out, or its offer back,
takes its grants with it.

To offer a directory group for access alone, open **Permissions**, **Groups
offered to workspaces**, choose the group and workspace, then **Offer the
group**. **Take back** ends it.

### Share only within email domains

1. Owners set domains under **Sharing** in **Workspace members**.
2. On the console's **Sharing domains** page, fill in **Every workspace
   shares only with addresses at** and **Save for every workspace**. Empty
   leaves it to owners.
3. To set one apart, choose it, give **Its domains**, or none for anyone,
   then **Set it apart**. **Put back** returns it.

A domain matches exactly: `example.com` does not allow `eu.example.com`.
With domains, invitations and grants reach only addresses at them, and a
share link opens only for a signed-in person whose address is at them and
proved. Links for anyone pause. An address is proved by an emailed code, a
vouching provider, a managing directory, or an invitation that named it.
Earlier access stays. **Remove those outside** takes away outsiders' own
places, keeping an active owner. Published sites are unaffected.

## Audit logs

With **Audit logs** on, **Audit log** shows every event, newest first:
who, what, workspace, when, address and client. It keeps IDs and names,
never a note's text, a search, a password or a token.

| Kind | What it records |
| --- | --- |
| Sign-ins | Sign-ins by every method, each failure with why; sign-outs; sessions ended; password changes; share links opened or refused |
| Permission changes | Members and roles; space and page access; teamspaces and private spaces; encrypted-workspace keys given; workspaces; API tokens made; features on or off; security settings, single sign-on and AI endpoints, from and to; data policies and legal hold; custom roles; service connections and integration apps, never secrets |
| Shares | Share links; sites, domains and publishing; invitations; webhooks |
| Exports | [REST API](../api/) requests giving text, rows or search results (up to 50 notes named, the rest counted); app exports from linked vaults; backups |
| Deletions | Notes deleted in the apps or API; API tokens revoked; service connections removed |

With **Provisioning** on, a directory's account changes are logged with
the directory as actor. The console's directory and token changes are
logged as an instance admin's.

A change and its record happen together: if the log cannot record it, it
does not happen. An encrypted workspace's notes appear by ID, and deletes
in its apps are not seen. Offline exports go untold.

### Find events

Filter by **Email**, **Kind**, **Workspace**, **Outcome**, and the days
**From** and **To**. Fifty show at a time; **Older** shows more.
**Details** show address, client and what changed. **Only theirs** shows
one person's events. Each event has a name, as **Signed in**, and its
code, as `session.signed_in`, which a SIEM sees.

### Keep the log

- Events are kept 365 days. Change it under **Keep events for**, 30 days
  to ten years.
- The log is append-only. Each event is chained by a hash, under a key from
  `NETHER_SECRET_KEY` when set. **Check the log** names the first event
  that does not hold. The server also writes the chain's last event to its
  own log hourly.
- An hourly purge deletes events past retention and is recorded.

### Send to a SIEM

Under **Sending to a SIEM**, the log goes to up to five destinations, each
getting every event in order. **Start with** sends events from then on, or
every event kept.

**Syslog over TLS**

1. Enter a host, and a port if not 6514.
2. Pick how to check its certificate: the system's authorities, a CA you
   paste, or its SHA-256 fingerprint. For mutual TLS, set
   `NETHER_AUDIT_SYSLOG_CERT` and `NETHER_AUDIT_SYSLOG_KEY`.

Events are RFC 5424 messages, length-framed as RFC 5425, facility 13, the
action as `MSGID`, the event as JSON, over TLS 1.2 or later. There is no
plain TCP or UDP. After a broken connection an event may arrive twice:
drop it by `id`.

**Webhook**

1. Enter an `https://` address, or `http://` on your own network.
2. Copy the `whsec_` secret the console shows once. The server seals it
   under `NETHER_SECRET_KEY`, so a webhook needs it.

Each `POST` holds up to 100 events, as
`{"type": "audit.events", "timestamp": ..., "data": {"events": [...]}}`,
signed as [Standard Webhooks](https://www.standardwebhooks.com), with
`webhook-id` kept on retries and `hash` and `prevHash` on each event.

A failing destination retries after 30 seconds, 1 minute, 2, 5 and 10,
then every 15 minutes, and is never turned off. The console shows the last
delivery, waiting events and last error. If the hourly purge deletes
events a destination never got, it records **Events a SIEM never got**,
`audit.export_gap`.
