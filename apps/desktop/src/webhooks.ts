// A workspace's webhooks (ADR 0060), as the app manages them for its
// owners and admins with the account's session: listed, added, changed,
// turned off and on, given a new secret, tested and removed, with their
// recent deliveries. A webhook's secret is in the answer that makes it or
// gives it a new one, and never again. A webhook posts Nether's signed JSON
// or, in Slack's format, a line of text, and tells of every note or of a
// folder's; Add to Slack makes one through the admin's Slack app (ADR 0090).
import { t } from "./messages.ts";
import { ServerError, request } from "./server.ts";

type Fetch = typeof fetch;

export const webhookEvents = ["note.created", "note.updated", "note.deleted"] as const;
export type WebhookEvent = (typeof webhookEvents)[number];

/** What a webhook sends: Nether's signed JSON, or Slack's and Mattermost's text. */
export type WebhookFormat = "standard" | "slack";

export interface Webhook {
  readonly id: string;
  /** Its address; a Slack one's without its last part, which is its secret. */
  readonly url: string;
  readonly format: WebhookFormat;
  /** The folder whose notes alone it tells of; empty for every note. */
  readonly folder: string;
  readonly events: readonly WebhookEvent[];
  readonly enabled: boolean;
  /** Since when its events fail with no success between; null while they arrive. */
  readonly failingSince: string | null;
  readonly lastError: string | null;
  readonly maker: { readonly id: string; readonly name: string };
  readonly createdAt: string;
}

export interface Delivery {
  readonly id: string;
  readonly type: string;
  readonly status: "waiting" | "sent" | "failed";
  readonly attempts: number;
  /** The last answer's status, if one came. */
  readonly answer: number | null;
  readonly error: string | null;
  readonly createdAt: string;
  readonly nextAt: string | null;
  readonly finishedAt: string | null;
}

export interface WebhookChange {
  readonly url?: string;
  readonly events?: readonly WebhookEvent[];
  readonly enabled?: boolean;
  readonly folder?: string;
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, base: string): string {
  if (typeof value !== "string") throw new ServerError(0, t("serverOddAnswer", { server: base }));
  return value;
}

function textOrNull(value: unknown, base: string): string | null {
  return value === null || value === undefined ? null : text(value, base);
}

function isEvent(value: unknown): value is WebhookEvent {
  return (webhookEvents as readonly unknown[]).includes(value);
}

function webhookOf(value: unknown, base: string): Webhook {
  const hook = record(value);
  const maker = record(hook.maker);
  return {
    id: text(hook.id, base),
    url: text(hook.url, base),
    format: hook.format === "slack" ? "slack" : "standard",
    folder: typeof hook.folder === "string" ? hook.folder : "",
    events: Array.isArray(hook.events) ? hook.events.filter(isEvent) : [],
    enabled: hook.enabled === true,
    failingSince: textOrNull(hook.failingSince, base),
    lastError: textOrNull(hook.lastError, base),
    maker: { id: text(maker.id, base), name: text(maker.name, base) },
    createdAt: text(hook.createdAt, base),
  };
}

function deliveryOf(value: unknown, base: string): Delivery {
  const item = record(value);
  return {
    id: text(item.id, base),
    type: text(item.type, base),
    status: item.status === "sent" ? "sent" : item.status === "failed" ? "failed" : "waiting",
    attempts: typeof item.attempts === "number" ? item.attempts : 0,
    answer: typeof item.answer === "number" ? item.answer : null,
    error: textOrNull(item.error, base),
    createdAt: text(item.createdAt, base),
    nextAt: textOrNull(item.nextAt, base),
    finishedAt: textOrNull(item.finishedAt, base),
  };
}

function path(workspaceId: string, rest = ""): string {
  return `/api/v1/workspaces/${workspaceId}/webhooks${rest}`;
}

/** A workspace's webhooks; refused to those who are not its owners or admins. */
export async function webhooks(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
): Promise<Webhook[]> {
  const answer = record(await request(fetcher, base, path(workspaceId), { token: session }));
  const list = Array.isArray(answer.webhooks) ? (answer.webhooks as unknown[]) : [];
  return list.map((item) => webhookOf(item, base));
}

/** Adds a webhook; its secret is given this once. */
export async function addWebhook(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  url: string,
  events: readonly WebhookEvent[],
  options: { readonly format?: WebhookFormat; readonly folder?: string } = {},
): Promise<{ readonly webhook: Webhook; readonly secret: string }> {
  const answer = await request(fetcher, base, path(workspaceId), {
    token: session,
    body: {
      url,
      events,
      ...(options.format === "slack" ? { format: options.format } : {}),
      ...(options.folder === undefined || options.folder === "" ? {} : { folder: options.folder }),
    },
  });
  return { webhook: webhookOf(answer, base), secret: text(record(answer).secret, base) };
}

/** Changes a webhook's address, events, or whether it is on. */
export async function changeWebhook(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  id: string,
  change: WebhookChange,
): Promise<Webhook> {
  const answer = await request(fetcher, base, path(workspaceId, `/${id}`), {
    method: "PATCH",
    token: session,
    body: change,
  });
  return webhookOf(answer, base);
}

/** Gives a webhook a new secret, which replaces the old one at once. */
export async function rollWebhookSecret(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  id: string,
): Promise<string> {
  const answer = await request(fetcher, base, path(workspaceId, `/${id}/secret`), {
    method: "POST",
    token: session,
    body: {},
  });
  return text(record(answer).secret, base);
}

/** Sends a webhook a test event, as soon as the server's worker next runs. */
export async function testWebhook(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  id: string,
): Promise<void> {
  await request(fetcher, base, path(workspaceId, `/${id}/test`), {
    method: "POST",
    token: session,
    body: {},
  });
}

export async function removeWebhook(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  id: string,
): Promise<void> {
  await request(fetcher, base, path(workspaceId, `/${id}`), { method: "DELETE", token: session });
}

/** Whether the server's admin set up a Slack app, which Add to Slack goes through. */
export async function slackOffered(
  fetcher: Fetch,
  base: string,
  session: string,
): Promise<boolean> {
  const answer = record(await request(fetcher, base, "/api/integrations", { token: session }));
  return answer.on === true && Array.isArray(answer.apps) && answer.apps.includes("slack");
}

/** Begins Add to Slack for a workspace: the address at Slack to open, and the start to wait on. */
export async function startAddToSlack(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
): Promise<{ readonly id: string; readonly address: string }> {
  const answer = record(
    await request(fetcher, base, "/api/integrations/slack-webhook/start", {
      token: session,
      body: { workspace: workspaceId },
    }),
  );
  return { id: text(answer.id, base), address: text(answer.address, base) };
}

/** How Add to Slack stands: waiting, asking on its page, or done, with why it did not add. */
export async function addToSlackState(
  fetcher: Fetch,
  base: string,
  session: string,
  id: string,
): Promise<{ readonly status: string; readonly message?: string }> {
  const answer = record(
    await request(fetcher, base, `/api/integrations/starts/${encodeURIComponent(id)}`, {
      token: session,
    }),
  );
  return {
    status: text(answer.status, base),
    ...(typeof answer.message === "string" ? { message: answer.message } : {}),
  };
}

/** A webhook's last 50 events, the latest first. */
export async function webhookDeliveries(
  fetcher: Fetch,
  base: string,
  session: string,
  workspaceId: string,
  id: string,
): Promise<Delivery[]> {
  const answer = record(
    await request(fetcher, base, path(workspaceId, `/${id}/deliveries`), { token: session }),
  );
  const list = Array.isArray(answer.deliveries) ? (answer.deliveries as unknown[]) : [];
  return list.map((item) => deliveryOf(item, base));
}
