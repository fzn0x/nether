---
title: Kubernetes and high availability
description: Run Nether on Kubernetes with its Helm chart, one node or several.
---

The Helm chart runs the Nether server on Kubernetes, one node or several.
It installs the server and a Job that migrates the database before each
upgrade. PostgreSQL and Valkey are yours, with their own failover and
backups. For a trial, `bundled.enabled` starts one of each, with no
failover.

The chart is at `oci://ghcr.io/fzn0x/charts/nether`, published with each
release. It needs Kubernetes 1.30 and Helm 3.8 or newer.

## Try it

```sh
helm install nether oci://ghcr.io/fzn0x/charts/nether \
  --set bundled.enabled=true
kubectl port-forward svc/nether 3000:80
```

Open `http://127.0.0.1:3000` and set the server up with the code from
the chart's Secret:

```sh
kubectl get secret nether -o jsonpath='{.data.NETHER_SETUP_CODE}' | base64 -d
```

## Use your own PostgreSQL and Valkey

You need PostgreSQL 16 or newer with failover, and Valkey or Redis 8.
[CloudNativePG](https://cloudnative-pg.io) gives a `-rw` Service that
always points at the primary, which is the address Nether needs.
`valkey-io/valkey-helm` runs Valkey with Sentinel. Valkey holds rate
limits and messages between nodes, nothing a restart loses for good.

1. Make a Secret with the addresses and the server's secrets:

   ```sh
   kubectl create secret generic nether-secrets \
     --from-literal=NETHER_DATABASE_URL='postgres://nether:<password>@nether-db-rw:5432/nether' \
     --from-literal=NETHER_REDIS_URL='redis://valkey:6379' \
     --from-literal=NETHER_SECRET_KEY="$(openssl rand -base64 32)" \
     --from-literal=NETHER_SETUP_CODE="$(openssl rand -hex 12)"
   ```

2. Install, naming the Secret and the server's address:

   ```sh
   helm install nether oci://ghcr.io/fzn0x/charts/nether \
     --set secrets.existingSecret=nether-secrets \
     --set server.publicUrl=https://nether.example.org
   ```

The chart reads each secret by the key `secrets.keys` names, the server's
variable by default. Without a Secret of your own, the chart makes one
from `secrets.databaseUrl` and the other `secrets` values, and makes up
`NETHER_SECRET_KEY` and the setup code once. That Secret stays after
`helm uninstall`. Keep its `NETHER_SECRET_KEY` with your backups: a
restore needs it.

`deploy/helm/nether/examples` has whole sets of values: one node behind
ingress-nginx, several nodes with S3 storage and an autoscaler, and
several behind a Gateway API Gateway.

## Attachments

With `storage.kind: disk`, the default, attachments and backups live on a
volume the chart claims, `storage.disk.size` large. Several nodes need a
volume every node reads:

- a `ReadWriteMany` volume, as NFS or CephFS give:
  `storage.disk.accessModes: [ReadWriteMany]`; or
- `storage.kind: s3` with `storage.s3.endpoint`, `bucket` and `region`,
  and the keys in the Secret.

## Reach it

The chart makes a Service on port 80. Ask for an Ingress with
`ingress.enabled` or a Gateway API `HTTPRoute` with `httpRoute.enabled`.
No sticky sessions are needed.

`/api/sync` and `/api/relay` are WebSockets that stay open. Give them an
hour of idle time:

| In front of Nether | Set |
| --- | --- |
| ingress-nginx | `nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"` and `proxy-send-timeout: "3600"` |
| HAProxy Ingress | `haproxy-ingress.github.io/timeout-tunnel: 1h` |
| A Gateway API Gateway | No request timeout on the route; check your implementation's idle timeout, as Envoy Gateway's `ClientTrafficPolicy` |
| A cloud load balancer | Its idle timeout, as AWS ALB's `idle_timeout.timeout_seconds=3600` |

Set `server.trustProxy` to your controller's addresses, or `uniquelocal`,
so the server reads clients' addresses from `X-Forwarded-For`.
ingress-nginx is retired, with no releases after March 2026; the examples
use it because many clusters still run it.

Sites on their own domains need a certificate per domain. Put
[Caddy](../self-hosting/#custom-domains-for-sites) in front, or make a
cert-manager `Certificate` for each. The chart makes neither.

## What the chart runs

- **The server**: a Deployment of one node, two with `ha.enabled`, or
  `replicaCount`. `autoscaling.enabled` scales on CPU from 2 to 10
  instead. Scaling the server scales sync.
- **Rolling updates**: a new node is ready before an old one stops. A
  PodDisruptionBudget keeps one up while a cluster node drains. Nodes
  spread across cluster nodes and zones.
- **Probes**: liveness at `/health`, which checks nothing else, so a
  database outage restarts no pod. Readiness at `/health/ready`, which
  fails while the database does not answer or the node drains.
- **Stopping**: a `preStop` sleep, then SIGTERM, then
  `NETHER_DRAIN_SECONDS` of serving, then the sockets close with 1012 and
  open documents are stored, within a 45-second grace period.
- **Migration Job**: runs `node dist/admin.js migrate` before each
  upgrade, and before the first install with your own PostgreSQL.
- **Security**: the image's non-root `node` user, a read-only root file
  system, every capability dropped, no service account token.

Set the common server variables under `server`: `publicUrl`,
`trustProxy`, `logLevel`, `drainSeconds`, `enterprise`. Put anything else
in `extraEnv`, as `[{ name: NETHER_MAIL_FROM, value: "Nether <nether@example.org>" }]`.
`values.schema.json` checks values as you install, and the chart refuses
values that cannot run.

## Upgrade

```sh
helm upgrade nether oci://ghcr.io/fzn0x/charts/nether --version <release> \
  --reuse-values
```

The migration Job runs with the new image first. Then pods roll one at a
time, so nobody is cut off and apps reconnect within a second or so. Back
up first.

- You can skip releases within one major release. Migrations run in order,
  in one transaction, under a lock every node takes.
- During a rollout the previous release runs on the new schema, because a
  release's migrations only add.
- To go back after a release that only added, run `helm rollback nether`.
  Past a release that removed something, restore the backup made before
  the upgrade, with the release that made it. See
  [Self-hosting](../self-hosting/#back-up-and-restore).

## High availability

Several nodes behind a load balancer keep serving when a node, machine or
zone fails, and upgrade with no downtime. It is the `ha` enterprise
feature, free like the rest. Set `NETHER_ENTERPRISE_HA=on` on every node,
read as each starts. The chart sets it with `ha.enabled`.

Every node needs:

- one PostgreSQL 16 or newer, with its own failover;
- one Valkey or Redis, `NETHER_REDIS_URL`;
- attachments every node reads: S3-compatible storage, or one shared
  volume with `NETHER_STORAGE_SHARED=on`;
- `NETHER_SETUP_CODE` while the server has no account.

A node with `NETHER_ENTERPRISE_HA=on` that lacks one stops at startup and
says which.

Good to know:

- Open notes are shared through Valkey, so people on different nodes see
  each other's edits and presence as they type.
- A workspace's changes are numbered in commit order by PostgreSQL, so a
  device that catches up misses nothing on any node.
- Hourly work runs once, whichever node claims it.
- The admin console's **Nodes** section lists nodes seen in the last two
  minutes. A node without `ha` that sees another says so in its log.
- A failed node costs nothing an app has. Apps keep their edits and send
  what the server lacks when they connect again, through another node.
- When Valkey is away, rate-limited routes such as sign-in answer 503, and
  two people on two nodes see each other's edits only once stored, a few
  seconds later. When Valkey returns, each node closes its connections,
  spread over five seconds, and apps sync again. Nothing is lost.
  `/health/ready` reports Valkey but stays ready.

### Failover runbook

1. **A node stopped answering.** Do nothing. The load balancer drops it
   when readiness fails, and Kubernetes restarts it when `/health` fails.
   Its log says why.
2. **PostgreSQL failed over.** Queries fail and readiness answers 503
   until the new primary takes the address. Apps keep their edits. Check
   the database address points at the primary (`-rw` in CloudNativePG).
3. **Valkey restarted or failed over.** Limits answer 503 until it is
   back. Check `NETHER_REDIS_URL` names the address that follows the
   primary.
4. **Every node fails at startup with "NETHER_ENTERPRISE_HA is on, and
   several nodes need ...".** Set what it names: Valkey's address, shared
   attachments, or the setup code.
5. **People see edits only after they are stored.** Some nodes run
   without `ha` or cannot reach Valkey. Check `NETHER_ENTERPRISE_HA` and
   `NETHER_REDIS_URL` on every node, and the console's **Nodes** section.
6. **A node was killed during an upgrade.** Start it again. Migrations run
   once under a lock, and the previous release runs on the new schema.
