---
title: Self-hosting
description: Run a Nether server with Docker Compose, then update and back it up.
---

A Nether server syncs vaults between devices, shares them and serves the
web app. One `docker compose up` starts it with PostgreSQL, Valkey and a
volume for attachments and backups. For Kubernetes, see
[Kubernetes](../kubernetes/).

## Start it

You need [Docker](https://docs.docker.com/get-started/get-docker/) with
Docker Compose 2.24 or later.

```sh
git clone https://github.com/fzn0x/nether.git
cd nether/deploy/docker
docker compose up -d
```

Compose pulls `ghcr.io/fzn0x/nether-server`, or builds it from the
repository when it cannot pull. Once a release has published the image,
the `docker-compose.yml` file alone is enough.

The server answers on `http://127.0.0.1:3000`, on this machine only.

## Set it up

A new server has no account. Its log has a one-time code that makes the
first account, the server's admin, with a first workspace:

```sh
docker compose logs server | grep "Set it up"
```

1. Open `http://127.0.0.1:3000` and choose **Sign in**. In the desktop
   app, run **Servers and signing in** and type the server's address.
2. Give the setup code, your name, email, password (12 characters or
   more) and the first workspace's name.
3. Invite the others from **Workspace members**, as the
   [servers guide](../servers/) shows.

To choose the code yourself, set `NETHER_SETUP_CODE`, as
`openssl rand -hex 12` makes one. A server of several nodes needs it, so
each node accepts the same code. Without an app, `POST /api/setup` does
the same:

```sh
curl -X POST http://127.0.0.1:3000/api/setup -H 'content-type: application/json' \
  -d '{"code":"ABCDE-FGHJK-LMNPQ-RSTUV","name":"Ada","email":"ada@example.org",
       "password":"at least twelve characters","workspace":"Team"}'
```

## Use HTTPS

Browsers keep the web app's sessions and offline copy only over HTTPS.
Put a reverse proxy in front of the server, on the same machine. With
[Caddy](https://caddyserver.com), which fetches its own certificate:

```text
nether.example.org {
	reverse_proxy 127.0.0.1:3000
}
```

Then set the server's address in a `.env` file beside
`docker-compose.yml`:

```sh
NETHER_PUBLIC_URL=https://nether.example.org
NETHER_TRUST_PROXY=uniquelocal
```

`uniquelocal` trusts any private address. That is safe while the server
is published on `127.0.0.1` alone, the default. The proxy must pass
WebSockets, which sync uses, on the same port.

[Published sites](../publishing/) are served at the same address under
`/p/`. The proxy needs nothing more for them.

## Custom domains for sites

A person can [put a site on their own domain](../publishing/#custom-domains)
and prove it with a TXT record. The proxy needs a certificate for each
domain. Caddy's on-demand TLS gets one on first request, after asking the
server whether a site holds the domain:

```text
{
	on_demand_tls {
		ask http://127.0.0.1:3000/api/sites/domain
	}
}

nether.example.org {
	reverse_proxy 127.0.0.1:3000
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3000
}
```

The server answers 200 only for a domain a published site holds. The
proxy must keep the request's host, so keep `NETHER_TRUST_PROXY` set. Each
site's owner points the domain here with an `A` or `CNAME` record.
Keep `NETHER_PUBLIC_URL` set: its host stays the server's own.

## Settings

Put settings in the `.env` file beside `docker-compose.yml`, one
`NAME=value` a line. Apply them with `docker compose up -d`. The first
three are Compose's own.

| Setting | Default | What it does |
| --- | --- | --- |
| `NETHER_PUBLISH` | `127.0.0.1:3000` | Address and port the server answers at; `0.0.0.0:3000` for every network |
| `NETHER_VERSION` | `latest` | Image version, as `0.2.1`, to stay on one release |
| `NETHER_POSTGRES_PASSWORD` | `nether` | PostgreSQL's password, read when its volume is first made; set it before the first start |
| `NETHER_PUBLIC_URL` | unset | The server's address. Needed for single sign-on, integrations and the app's copied site links |
| `NETHER_TRUST_PROXY` | unset | Proxies to believe about client addresses: `on`, `off`, or addresses and ranges separated by commas, as `uniquelocal` |
| `NETHER_SETUP_CODE` | made and logged | The setup code, 16 to 64 characters. Several nodes need it |
| `NETHER_SMTP_URL` | unset, no email | `smtp://` or `smtps://` address for sign-in codes and mentions |
| `NETHER_MAIL_FROM` | unset | Sender, as `Nether <nether@example.org>`. Setting it without `NETHER_SMTP_URL` stops the server |
| `NETHER_OIDC_ISSUER`, `NETHER_OIDC_CLIENT_ID`, `NETHER_OIDC_CLIENT_SECRET` | unset | Single sign-on with your OpenID Connect provider. The issuer needs the client ID and `NETHER_PUBLIC_URL`; the others without the issuer stop the server |
| `NETHER_OIDC_NAME`, `NETHER_OIDC_SIGN_UP` | `single sign-on`, off | The button's name, and `on` to make accounts on first sign-in |
| `NETHER_SECRET_KEY` | unset, nothing sealed | 32 random bytes in base64, from `openssl rand -base64 32`. Seals provider keys, bind passwords, integration secrets and webhook secrets. A restored backup needs the same key |
| `NETHER_SSO_PRIVATE` | unset, public only | Lets SAML and OpenID Connect providers be on your network: `on`, an address or a range |
| `NETHER_SSO_ENFORCE` | unpinned, required sign-in enforced | `off` lets everyone in another way when a required provider breaks |
| `NETHER_LDAP_PRIVATE` | unset, public only | Lets the server read an LDAP directory on your network, as `10.0.0.0/8` |
| `NETHER_STORAGE` | `disk` | `disk` or `s3` for attachments. The image keeps disk attachments in `/data/attachments` |
| `NETHER_S3_ENDPOINT`, `NETHER_S3_BUCKET`, `NETHER_S3_ACCESS_KEY`, `NETHER_S3_SECRET_KEY` | unset | The bucket, required with `NETHER_STORAGE=s3` |
| `NETHER_S3_REGION` | `us-east-1` | The bucket's region |
| `NETHER_STORAGE_SHARED` | unset | `on` when every node mounts one disk volume |
| `NETHER_BACKUP` | `off` | `off`, `disk` or `s3` for scheduled backups. The image writes disk backups to `/data/backups` |
| `NETHER_BACKUP_HOURS`, `NETHER_BACKUP_KEEP` | 24, 7 | Hours between backups, 1 to 8760, and how many to keep, 1 to 1000 |
| `NETHER_BACKUP_S3_BUCKET`, `NETHER_BACKUP_S3_PREFIX` | unset, `nether-backups/` | Bucket and prefix for `NETHER_BACKUP=s3`, which also needs the S3 endpoint and keys above |
| `NETHER_HISTORY_DAYS` | 30 | Days of earlier note states kept, 1 to 36500 |
| `NETHER_WEBHOOK_PRIVATE` | unset, public only | Lets webhooks reach your network: `on`, an address or a range as `10.0.0.0/8`. Those may use `http://` |
| `NETHER_AI` | `on` | `on`, `admin` (only your providers) or `off` (no AI through the server) |
| `NETHER_AI_PRIVATE` | unset, public only | Lets your providers reach a model on your network, as Ollama. Accounts' own providers reach public addresses only |
| `NETHER_AI_ENDPOINTS` | unset | With **Data policies** on, locks every app to these addresses, comma-separated. See [AI endpoints](../admin/#ai-endpoints) |
| `NETHER_INTEGRATIONS` | `on` | `off` keeps no connections and relays nothing; kept connections stay for accounts to remove |
| `NETHER_INTEGRATIONS_PRIVATE` | unset, public only | Lets the relay reach your network, as a Nextcloud, over `http://` too |
| `NETHER_GITHUB_CLIENT_ID`, `NETHER_GITHUB_CLIENT_SECRET` | unset | Your GitHub app. Set together. Needs `NETHER_PUBLIC_URL` and `NETHER_SECRET_KEY` |
| `NETHER_GITHUB_URL` | `https://github.com` | A GitHub Enterprise Server's address; needs the client ID |
| `NETHER_GOOGLE_CLIENT_ID`, `NETHER_GOOGLE_CLIENT_SECRET` | unset | Your Google OAuth client. Same needs |
| `NETHER_SLACK_CLIENT_ID`, `NETHER_SLACK_CLIENT_SECRET` | unset | Your Slack app. Same needs |
| `NETHER_ENTERPRISE_AUDIT`, `_SSO`, `_SCIM`, `_POLICIES`, `_PERMISSIONS`, `_ADMIN` | unset, the console decides | `on` or `off` fixes that feature here |
| `NETHER_ENTERPRISE_HA` | unset | `on` on every node of a server of several nodes. Set here alone |
| `NETHER_DRAIN_SECONDS` | 5; 0 in Compose | How long a stopping node keeps serving, 0 to 300 |
| `NETHER_NODE_NAME` | the machine's name | The node's name in the console |
| `NETHER_AUDIT_RETENTION_DAYS` | 365 | Fixes how long the audit log keeps events; see [Audit logs](../admin/#audit-logs) |

Settings the console also sets, as sessions and sign-in limits, are in
[the admin console](../admin/#features).

The server reads every other setting of the
[server's configuration](https://github.com/fzn0x/nether/tree/main/apps/server#configuration)
from the same file.

Good to know:

- The relay reads back what it reaches to the account that asked. Allow
  only what your members may read.
- Integration settings are also in the
  [admin console](../admin/#integrations); see
  [Integrations](../integrations/) and [AI](../ai/) for the user side.

## Update

```sh
docker compose pull
docker compose up -d
```

The server migrates its database as it starts. You can skip releases
within one major release. To pick when to move, set `NETHER_VERSION` and
change it when you are ready. Back up first.

When it stops, the server answers 503 at `/health/ready`, waits
`NETHER_DRAIN_SECONDS`, then closes. Apps connect again on their own.
Compose sets the wait to 0, since its one node has no other. Behind a
load balancer with several nodes, keep the default of 5 seconds.

Rolling upgrades of several nodes work because a release's migrations
only add: the previous release runs on the new schema. A node refuses to
start only when a later step needs a newer release than its own, and says
which. Back to the previous release:

- After a release that only added to the schema, run the previous release.
- Past a release that removed something, restore the backup made before
  the upgrade, with the release that made it.

## Back up and restore

Data is in two volumes: `database` and `files`, which holds attachments
and the server's backups. Add to `.env`:

```sh
NETHER_BACKUP=disk
```

The server then writes one file a day to `/data/backups`, holding the
database and every attachment, and keeps the newest seven. To make one now
and copy it off this machine:

```sh
docker compose exec server node dist/admin.js backup /data/backups/now.ndjson.gz
docker compose cp server:/data/backups/now.ndjson.gz .
```

A backup restores into a new, empty server, from the server that made it
or an older one of the same major release. With `nether.ndjson.gz` in the
current folder:

```sh
docker compose down --volumes      # deletes the server's data
docker compose run --rm --volume "$PWD:/restore:ro" server \
  node dist/admin.js restore /restore/nether.ndjson.gz
docker compose up -d
```

The first line deletes the database and files volumes, so keep the backup
outside them. The restore refuses a database that has data. Accounts,
sessions, workspaces, notes and attachments come back as they were.
