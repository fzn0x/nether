import { describe, expect, it } from "vitest";
import {
  type SlackPlace,
  SlackRefused,
  identify,
  readWho,
  revokeSlack,
  slack,
  slackAuthorizeUrl,
  slackConnection,
  slackInstall,
  slackInstallUrl,
  slackTokens,
  slackWho,
} from "../src/index.ts";

// Slack's OAuth v2 and Web API, answered as Slack's documentation shows
// them: 200 with `ok` for each method, `oauth.v2.access` giving a user
// token in `authed_user`, and `auth.test` naming the person and the
// workspace's address. No test reaches Slack.

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

function fakeFetch(answers: (() => Response)[]): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value;
    });
    sent.push({
      url: input instanceof URL ? input.href : typeof input === "string" ? input : input.url,
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    const answer = answers.shift();
    if (answer === undefined) return Promise.reject(new Error("no answer"));
    return Promise.resolve(answer());
  };
  return { fetch, sent };
}

const client = { id: "client-1", secret: "s3cret" };
const who = {
  ok: true,
  url: "https://acme.slack.com/",
  team: "Acme",
  user: "ada",
  team_id: "T0123",
  user_id: "U0123",
};

describe("Slack's OAuth", () => {
  it("asks for the user scopes alone, with PKCE", () => {
    const address = new URL(
      slackAuthorizeUrl({
        place: slack,
        clientId: "client-1",
        redirect: "https://nether.example.org/api/integrations/slack/callback",
        state: "st4te",
        challenge: "ch4llenge",
      }),
    );
    expect(address.origin + address.pathname).toBe("https://slack.com/oauth/v2/authorize");
    expect(Object.fromEntries(address.searchParams)).toEqual({
      client_id: "client-1",
      user_scope:
        "channels:history,groups:history,im:history,mpim:history,channels:read,groups:read,users:read",
      redirect_uri: "https://nether.example.org/api/integrations/slack/callback",
      state: "st4te",
      code_challenge: "ch4llenge",
      code_challenge_method: "S256",
    });
  });

  it("exchanges a code for the user token in authed_user, and refreshes a rotating one", async () => {
    const fake = fakeFetch([
      () =>
        Response.json({
          ok: true,
          app_id: "A0123",
          authed_user: {
            id: "U0123",
            scope: "channels:history",
            access_token: "t0ken",
            token_type: "user",
            refresh_token: "r3fresh",
            expires_in: 43_200,
          },
          team: { id: "T0123", name: "Acme" },
        }),
      () =>
        Response.json({
          ok: true,
          access_token: "t0ken-2",
          refresh_token: "r3fresh-2",
          expires_in: 43_200,
          token_type: "user",
        }),
      () => Response.json({ ok: false, error: "invalid_code" }),
    ]);
    expect(
      await slackTokens(
        slack,
        client,
        { code: "c0de", redirect_uri: "https://x/cb", code_verifier: "v3rifier" },
        fake.fetch,
        1_000,
      ),
    ).toEqual({ token: "t0ken", refresh: "r3fresh", expires: 1_000 + 43_200_000 });
    expect(fake.sent[0]?.url).toBe("https://slack.com/api/oauth.v2.access");
    expect(Object.fromEntries(new URLSearchParams(fake.sent[0]?.body))).toEqual({
      client_id: "client-1",
      client_secret: "s3cret",
      code: "c0de",
      redirect_uri: "https://x/cb",
      code_verifier: "v3rifier",
    });
    expect(
      await slackTokens(
        slack,
        client,
        { grant_type: "refresh_token", refresh_token: "r3fresh" },
        fake.fetch,
        0,
      ),
    ).toEqual({ token: "t0ken-2", refresh: "r3fresh-2", expires: 43_200_000 });
    const refused = await slackTokens(slack, client, { code: "x" }, fake.fetch).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(SlackRefused);
    expect(refused).toMatchObject({
      error: "invalid_code",
      message: "Slack's oauth.v2.access said invalid_code.",
    });
  });

  it("learns whom a token acts as, and revokes it", async () => {
    const fake = fakeFetch([
      () => Response.json(who),
      () => Response.json({ ok: false, error: "invalid_auth" }),
      () => Response.json({ ok: true, revoked: true }),
    ]);
    expect(await slackWho(slack, "t0ken", fake.fetch)).toEqual({
      user: "ada",
      team: "Acme",
      web: "acme.slack.com",
    });
    expect(fake.sent[0]).toMatchObject({
      url: "https://slack.com/api/auth.test",
      method: "POST",
      headers: { authorization: "Bearer t0ken" },
    });
    await expect(slackWho(slack, "t0ken", fake.fetch)).rejects.toThrow(
      "Slack's auth.test said invalid_auth.",
    );
    await revokeSlack(slack, { token: "t0ken" }, fake.fetch);
    await revokeSlack(slack, {}, fake.fetch);
    expect(fake.sent.at(-1)).toMatchObject({
      url: "https://slack.com/api/auth.revoke",
      headers: { authorization: "Bearer t0ken" },
    });
    expect(readWho({ ok: true, url: "not an address" })).toBeUndefined();
    expect(readWho({ ok: false })).toBeUndefined();
  });
});

describe("Add to Slack", () => {
  it("asks for incoming-webhook alone, and gives the channel's address", async () => {
    const address = new URL(
      slackInstallUrl({
        place: slack,
        clientId: "client-1",
        redirect: "https://nether.example.org/api/integrations/slack/callback",
        state: "st4te",
        challenge: "ch4llenge",
      }),
    );
    expect(Object.fromEntries(address.searchParams)).toEqual({
      client_id: "client-1",
      scope: "incoming-webhook",
      redirect_uri: "https://nether.example.org/api/integrations/slack/callback",
      state: "st4te",
      code_challenge: "ch4llenge",
      code_challenge_method: "S256",
    });
    const hookUrl = ["https://hooks.slack.com", "services", "T0", "B0", "s3cret"].join("/");
    const fake = fakeFetch([
      () =>
        Response.json({
          ok: true,
          access_token: "t0ken",
          token_type: "bot",
          scope: "incoming-webhook",
          team: { id: "T0", name: "Acme" },
          incoming_webhook: { channel: "#launch", channel_id: "C0", url: hookUrl },
        }),
      () => Response.json({ ok: true, access_token: "t0ken", incoming_webhook: { url: "nope" } }),
    ]);
    expect(await slackInstall(slack, client, { code: "c0de" }, fake.fetch)).toEqual({
      token: "t0ken",
      webhook: hookUrl,
      channel: "#launch",
      team: "Acme",
    });
    await expect(slackInstall(slack, client, { code: "c0de" }, fake.fetch)).rejects.toThrow(
      "Slack gave no channel's address.",
    );
  });
});

describe("Slack connections", () => {
  const place: SlackPlace = {
    authorize: "https://slack.test/oauth",
    api: "https://slack.test/api/",
  };

  it("reach Slack's Web API, named by their workspace once known", () => {
    expect(slackConnection({ id: "s1", name: "" })).toEqual({
      id: "s1",
      service: "slack",
      name: "Slack",
      account: "",
      address: "https://slack.com/api/",
      web: "",
      origins: ["https://slack.com"],
    });
    expect(
      slackConnection({ id: "s1", name: "", account: "ada", web: "acme.slack.com", place }),
    ).toMatchObject({
      name: "Slack (acme)",
      account: "ada",
      web: "acme.slack.com",
      address: "https://slack.test/api/",
      origins: ["https://slack.test"],
    });
    expect(slackConnection({ id: "s1", name: " Work ", web: "acme.slack.com" }).name).toBe("Work");
  });

  it("check by auth.test, learning the person and the workspace's host", async () => {
    const connection = slackConnection({ id: "s1", name: "" });
    const fake = fakeFetch([
      () => Response.json(who),
      () => Response.json({ ok: false, error: "token_revoked" }),
      () => Response.json({ ok: false, error: "ratelimited" }),
      () => new Response("", { status: 503 }),
    ]);
    const check = () => identify(connection, { token: "t0ken" }, fake.fetch, false);
    expect(await check()).toEqual({ account: "ada", web: "acme.slack.com" });
    expect(fake.sent[0]).toMatchObject({
      url: "https://slack.com/api/auth.test",
      method: "POST",
      headers: { authorization: "Bearer t0ken" },
    });
    expect(await check()).toEqual({ problem: { problem: "unauthorized" } });
    expect(await check()).toEqual({
      problem: { problem: "unreachable", message: "Slack said ratelimited." },
    });
    expect(await check()).toEqual({ problem: { problem: "status", status: 503 } });
  });
});
