// OAuth with the admin's own apps (ADR 0090), against a fake GitHub on the
// loopback address, at an Enterprise Server's paths, answering as GitHub's
// documentation shows: the console's app, its secret sealed and never
// shown; a start with its state and PKCE challenge; the callback taken
// once, its code exchanged with the client's secret and the verifier, and
// a page that asks before anything is kept; Connect keeping the
// connection, Cancel and ten minutes unanswered revoking the token; the
// relay refreshing a token that expires, and once more after a 401; and a
// removed connection's token revoked. And a fake Google, answering as its
// OAuth and API documentation shows: one app for Google Calendar and Google
// Drive, each its own scope, an ID token naming the email, Google
// Calendar's CalDAV principal and Drive's about checked before the page
// asks, and refresh tokens Google keeps. And a fake Slack, answering as
// its OAuth v2 and Web API documentation shows: 200 with `ok`, a user
// token in `authed_user` that rotates, and `auth.test` naming the person
// and the workspace's host.
import { createHash } from "node:crypto";
import type { GooglePlace, SlackPlace } from "@nether/integrations";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type SetUp, type TestServer, bearer, setUp, startServer } from "./app.ts";

let running: TestServer | undefined;
const fakes: Server[] = [];

afterEach(async () => {
  await running?.close();
  running = undefined;
  for (const server of fakes.splice(0)) await new Promise((resolve) => server.close(resolve));
});

type Test = TestServer & SetUp;

const publicUrl = "https://nether.example.org";

async function start(
  env: Record<string, string> = {},
  googlePlace?: GooglePlace,
  slackPlace?: SlackPlace,
): Promise<Test> {
  running = await startServer({
    env: {
      NETHER_SECRET_KEY: Buffer.alloc(32, 8).toString("base64"),
      NETHER_INTEGRATIONS_PRIVATE: "loopback",
      NETHER_PUBLIC_URL: publicUrl,
      ...env,
    },
    ...(googlePlace === undefined ? {} : { googlePlace }),
    ...(slackPlace === undefined ? {} : { slackPlace }),
  });
  return { ...running, ...(await setUp(running)) };
}

interface Heard {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  readonly body: Record<string, unknown>;
}

/** GitHub, as an Enterprise Server's paths have it: tokens, whom they act as, their revoking, and a repository. */
async function fakeGitHub() {
  const heard: Heard[] = [];
  let tokens = 0;
  let challenge = "";
  const state = { expiresIn: 28_800, refuseNext: false };
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    request.on("end", () => {
      const body = (text === "" ? {} : JSON.parse(text)) as Record<string, unknown>;
      const path = request.url ?? "";
      heard.push({
        method: request.method ?? "",
        path,
        authorization: request.headers.authorization,
        body,
      });
      const json = (status: number, value: unknown) =>
        response
          .writeHead(status, { "content-type": "application/json" })
          .end(JSON.stringify(value));
      if (path === "/login/oauth/access_token") {
        if (body.client_secret !== "s3cret")
          return json(200, { error: "incorrect_client_credentials" });
        if (body.grant_type !== "refresh_token") {
          // The verifier's hash is the challenge the start sent.
          const verifier = String(body.code_verifier);
          if (createHash("sha256").update(verifier).digest("base64url") !== challenge) {
            return json(200, { error: "bad_verification_code" });
          }
        }
        tokens++;
        return json(200, {
          access_token: `tok${String(tokens)}`,
          refresh_token: `ref${String(tokens)}`,
          expires_in: state.expiresIn,
          token_type: "bearer",
        });
      }
      if (path === "/api/v3/user") return json(200, { login: "octocat", id: 1 });
      if (path.startsWith("/api/v3/applications/")) return response.writeHead(204).end();
      if (path === "/api/v3/repos/octocat/Hello-World/issues/1") {
        if (state.refuseNext) {
          state.refuseNext = false;
          return json(401, { message: "Bad credentials" });
        }
        return json(200, { number: 1, title: "Found a bug" });
      }
      return json(404, { message: "Not Found" });
    });
  });
  fakes.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    origin,
    heard,
    state,
    setChallenge(value: string) {
      challenge = value;
    },
  };
}

async function setApp(test: Test, origin: string, token = test.token) {
  return test.server.inject({
    method: "PUT",
    url: "/api/instance/integrations/github",
    headers: bearer(token),
    payload: { clientId: "Iv1.abc", secret: "s3cret", url: origin },
  });
}

/** Starts, and comes back from GitHub as its authorize page would send the browser. */
async function connectUntilAsked(test: Test, github: Awaited<ReturnType<typeof fakeGitHub>>) {
  const started = await test.server.inject({
    method: "POST",
    url: "/api/integrations/github/start",
    headers: bearer(test.token),
  });
  expect(started.statusCode).toBe(201);
  const { id, address } = started.json<{ id: string; address: string }>();
  const asked = new URL(address);
  github.setChallenge(asked.searchParams.get("code_challenge") ?? "");
  const state = asked.searchParams.get("state") ?? "";
  const callback = await test.server.inject({
    method: "GET",
    url: `/api/integrations/github/callback?code=c0de&state=${encodeURIComponent(state)}`,
  });
  return { id, asked, state, callback };
}

function answer(test: Test, id: string, page: string, choice: "connect" | "cancel") {
  const token = /name="answer" value="([^"]+)"/.exec(page)?.[1] ?? "";
  return test.server.inject({
    method: "POST",
    url: `/api/integrations/starts/${id}/answer`,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({ answer: token, choice }).toString(),
  });
}

describe("the admin's apps", () => {
  it("are set by instance admins in the console, their secrets never shown", async () => {
    const test = await start();
    const github = await fakeGitHub();
    expect((await setApp(test, github.origin)).statusCode).toBe(204);
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/instance/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json()).toEqual({
      on: true,
      keepsSecrets: true,
      publicUrl,
      apps: [
        {
          service: "github",
          pinned: false,
          clientId: "Iv1.abc",
          hasSecret: true,
          url: github.origin,
          callback: `${publicUrl}/api/integrations/github/callback`,
        },
        {
          service: "google",
          pinned: false,
          clientId: "",
          hasSecret: false,
          url: "",
          callback: `${publicUrl}/api/integrations/google/callback`,
        },
        {
          service: "slack",
          pinned: false,
          clientId: "",
          hasSecret: false,
          url: "",
          callback: `${publicUrl}/api/integrations/slack/callback`,
        },
      ],
    });
    expect(listed.body).not.toContain("s3cret");
    // A change keeps the secret when none is given.
    const renamed = await test.server.inject({
      method: "PUT",
      url: "/api/instance/integrations/github",
      headers: bearer(test.token),
      payload: { clientId: "Iv1.def", url: github.origin },
    });
    expect(renamed.statusCode).toBe(204);
    const bad = await test.server.inject({
      method: "PUT",
      url: "/api/instance/integrations/github",
      headers: bearer(test.token),
      payload: { clientId: "Iv1.abc", secret: "x", url: "https://github.com/some/path" },
    });
    expect(bad.statusCode).toBe(400);
    const removed = await test.server.inject({
      method: "DELETE",
      url: "/api/instance/integrations/github",
      headers: bearer(test.token),
    });
    expect(removed.statusCode).toBe(204);
    const members = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(members.json<{ apps: string[] }>().apps).toEqual([]);
  });

  it("are pinned by the environment, which the console cannot change", async () => {
    const test = await start({
      NETHER_GITHUB_CLIENT_ID: "Iv1.env",
      NETHER_GITHUB_CLIENT_SECRET: "s3cret",
      NETHER_GITHUB_URL: "https://github.example.org",
    });
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/instance/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json<{ apps: unknown[] }>().apps).toEqual([
      expect.objectContaining({
        pinned: true,
        clientId: "Iv1.env",
        url: "https://github.example.org",
      }),
      expect.objectContaining({ service: "google", pinned: false }),
      expect.objectContaining({ service: "slack", pinned: false }),
    ]);
    expect((await setApp(test, "https://github.com")).statusCode).toBe(409);
  });
});

describe("connecting through an app", () => {
  it("asks on the callback's page, keeps the connection on Connect, and its relay refreshes the token", async () => {
    const test = await start();
    const github = await fakeGitHub();
    await setApp(test, github.origin);
    const members = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(members.json<{ apps: string[] }>().apps).toEqual(["github"]);
    // The token expires soon, so the relay's first request refreshes it.
    github.state.expiresIn = 30;
    const { id, asked, state, callback } = await connectUntilAsked(test, github);
    expect(asked.origin + asked.pathname).toBe(`${github.origin}/login/oauth/authorize`);
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      client_id: "Iv1.abc",
      redirect_uri: `${publicUrl}/api/integrations/github/callback`,
      scope: "repo",
      code_challenge_method: "S256",
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(callback.body).toContain(
      "Connect GitHub account <strong>octocat</strong> to <strong>Ada@Example.org</strong> on nether.example.org?",
    );
    expect(github.heard[0]).toMatchObject({
      method: "POST",
      path: "/login/oauth/access_token",
      body: { client_id: "Iv1.abc", client_secret: "s3cret", code: "c0de" },
    });
    // Nothing is kept until the person answers; the callback is taken once.
    const status = () =>
      test.server.inject({
        method: "GET",
        url: `/api/integrations/starts/${id}`,
        headers: bearer(test.token),
      });
    expect((await status()).json()).toEqual({ status: "asking" });
    const again = await test.server.inject({
      method: "GET",
      url: `/api/integrations/github/callback?code=c0de&state=${encodeURIComponent(state)}`,
    });
    expect(again.statusCode).toBe(400);
    const wrong = await test.server.inject({
      method: "POST",
      url: `/api/integrations/starts/${id}/answer`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "answer=guess&choice=connect",
    });
    expect(wrong.statusCode).toBe(400);
    const connected = await answer(test, id, callback.body, "connect");
    expect(connected.body).toContain("GitHub account octocat is connected.");
    const done = (await status()).json<{ status: string; connection: string }>();
    expect(done.status).toBe("connected");
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    const host = new URL(github.origin).host;
    expect(listed.json<{ connections: unknown[] }>().connections).toEqual([
      {
        id: done.connection,
        service: "github",
        name: "GitHub (octocat)",
        account: "octocat",
        address: `${github.origin}/api/v3/`,
        web: host,
        origins: [github.origin],
      },
    ]);
    expect(listed.body).not.toContain("tok1");

    // The relay refreshes the token before it expires, then sends with the new one.
    github.state.expiresIn = 28_800;
    const relay = (url: string) =>
      test.server.inject({
        method: "POST",
        url: `/api/integrations/connections/${done.connection}/fetch`,
        headers: bearer(test.token),
        payload: { url, method: "GET", headers: {}, as: "text" },
      });
    expect((await relay("repos/octocat/Hello-World/issues/1")).json()).toMatchObject({
      status: 200,
    });
    const refreshed = github.heard.find((each) => each.body.grant_type === "refresh_token");
    expect(refreshed?.body).toMatchObject({ refresh_token: "ref1", client_secret: "s3cret" });
    expect(github.heard.at(-1)?.authorization).toBe("Bearer tok2");
    // Refused once, it refreshes again and asks once more.
    github.state.refuseNext = true;
    expect((await relay("repos/octocat/Hello-World/issues/1")).json()).toMatchObject({
      status: 200,
    });
    expect(github.heard.at(-1)?.authorization).toBe("Bearer tok3");

    // Removed, its token is revoked at GitHub with the client's credentials.
    const removed = await test.server.inject({
      method: "DELETE",
      url: `/api/integrations/connections/${done.connection}`,
      headers: bearer(test.token),
    });
    expect(removed.statusCode).toBe(204);
    expect(github.heard.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/api/v3/applications/Iv1.abc/token",
      authorization: `Basic ${Buffer.from("Iv1.abc:s3cret").toString("base64")}`,
      body: { access_token: "tok3" },
    });
  });

  it("keeps nothing on Cancel, nor after ten minutes unanswered, and revokes the token", async () => {
    const test = await start();
    const github = await fakeGitHub();
    await setApp(test, github.origin);
    const first = await connectUntilAsked(test, github);
    const cancelled = await answer(test, first.id, first.callback.body, "cancel");
    expect(cancelled.body).toContain("Nothing was connected");
    expect(github.heard.at(-1)).toMatchObject({ method: "DELETE", body: { access_token: "tok1" } });
    const second = await connectUntilAsked(test, github);
    await test.db.query(
      "UPDATE integration_starts SET expires_at = now() - interval '1 minute' WHERE id = $1",
      [second.id],
    );
    const status = await test.server.inject({
      method: "GET",
      url: `/api/integrations/starts/${second.id}`,
      headers: bearer(test.token),
    });
    expect(status.json()).toMatchObject({ status: "expired" });
    expect(github.heard.at(-1)).toMatchObject({ method: "DELETE", body: { access_token: "tok2" } });
    expect((await answer(test, second.id, second.callback.body, "connect")).statusCode).toBe(400);
    const { rows } = await test.db.query("SELECT count(*) AS count FROM integration_connections");
    expect(Number(rows[0]?.count)).toBe(0);
    // GitHub's refusal ends the start too.
    const started = await test.server.inject({
      method: "POST",
      url: "/api/integrations/github/start",
      headers: bearer(test.token),
    });
    const state =
      new URL(started.json<{ address: string }>().address).searchParams.get("state") ?? "";
    const denied = await test.server.inject({
      method: "GET",
      url: `/api/integrations/github/callback?error=access_denied&state=${encodeURIComponent(state)}`,
    });
    expect(denied.body).toContain("GitHub gave no access.");
  });

  it("starts nowhere without an app, an address, or a key", async () => {
    const test = await start({ NETHER_PUBLIC_URL: "" });
    const started = await test.server.inject({
      method: "POST",
      url: "/api/integrations/github/start",
      headers: bearer(test.token),
    });
    expect(started.statusCode).toBe(409);
    const callback = await test.server.inject({
      method: "GET",
      url: "/api/integrations/github/callback?code=x&state=none",
    });
    expect(callback.statusCode).toBe(400);
    expect(callback.body).toContain("This start has ended, or was answered already.");
  });
});

/** Google, as its OAuth and API documentation shows them: its token endpoint, revoking, Calendar's CalDAV and Drive. */
async function fakeGoogle() {
  const heard: {
    readonly method: string;
    readonly path: string;
    readonly body: string;
    readonly authorization: string | undefined;
  }[] = [];
  let tokens = 0;
  let challenge = "";
  const state = { expiresIn: 3599, refuseNext: false, verified: true };
  const email = "ada.lovelace@example.com";
  /** An ID token shaped as Google's, its claims in its middle part. */
  const idToken = () => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return [part({ alg: "RS256" }), part({ email, email_verified: state.verified }), "c2ln"].join(
      ".",
    );
  };
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    request.on("end", () => {
      const path = request.url ?? "";
      heard.push({
        method: request.method ?? "",
        path,
        body: text,
        authorization: request.headers.authorization,
      });
      const json = (status: number, value: unknown) =>
        response
          .writeHead(status, { "content-type": "application/json" })
          .end(JSON.stringify(value));
      if (path === "/token") {
        const form = Object.fromEntries(new URLSearchParams(text));
        if (form.client_secret !== "s3cret") return json(401, { error: "invalid_client" });
        tokens++;
        if (form.grant_type === "refresh_token") {
          if (form.refresh_token !== "gref1") return json(400, { error: "invalid_grant" });
          return json(200, { access_token: `gtok${String(tokens)}`, expires_in: state.expiresIn });
        }
        if (
          createHash("sha256")
            .update(form.code_verifier ?? "")
            .digest("base64url") !== challenge
        ) {
          return json(400, { error: "invalid_grant", error_description: "Bad code verifier." });
        }
        return json(200, {
          access_token: `gtok${String(tokens)}`,
          refresh_token: "gref1",
          expires_in: state.expiresIn,
          token_type: "Bearer",
          id_token: idToken(),
        });
      }
      if (path === "/revoke") return response.writeHead(200).end();
      if (path === `/caldav/v2/${email}/user` && request.method === "PROPFIND") {
        return response
          .writeHead(207, { "content-type": "application/xml; charset=utf-8" })
          .end('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>');
      }
      if (path === "/drive/v3/about?fields=user") {
        return json(200, { user: { displayName: "Ada", emailAddress: email } });
      }
      if (path.startsWith("/drive/v3/files/doc1")) {
        if (state.refuseNext) {
          state.refuseNext = false;
          return json(401, { error: { code: 401, message: "Invalid Credentials" } });
        }
        return json(200, {
          id: "doc1",
          name: "Plan",
          mimeType: "application/vnd.google-apps.document",
        });
      }
      return json(404, { error: { code: 404 } });
    });
  });
  fakes.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const place: GooglePlace = {
    authorize: `${origin}/o/oauth2/v2/auth`,
    token: `${origin}/token`,
    revoke: `${origin}/revoke`,
    calendar: `${origin}/caldav/v2/`,
    drive: `${origin}/drive/v3/`,
  };
  return {
    origin,
    place,
    email,
    heard,
    state,
    setChallenge(value: string) {
      challenge = value;
    },
  };
}

async function setGoogle(test: Test) {
  return test.server.inject({
    method: "PUT",
    url: "/api/instance/integrations/google",
    headers: bearer(test.token),
    // An address given for Google is not kept: its app is at Google's.
    payload: { clientId: "client-1", secret: "s3cret", url: "https://elsewhere.example.org" },
  });
}

/** Starts one of Google's services, and comes back as Google's consent page would send the browser. */
async function connectGoogle(
  test: Test,
  google: Awaited<ReturnType<typeof fakeGoogle>>,
  service: "google-calendar" | "google-drive",
) {
  const started = await test.server.inject({
    method: "POST",
    url: `/api/integrations/${service}/start`,
    headers: bearer(test.token),
  });
  expect(started.statusCode).toBe(201);
  const { id, address } = started.json<{ id: string; address: string }>();
  const asked = new URL(address);
  google.setChallenge(asked.searchParams.get("code_challenge") ?? "");
  const state = asked.searchParams.get("state") ?? "";
  const callback = await test.server.inject({
    method: "GET",
    url: `/api/integrations/google/callback?code=c0de&state=${encodeURIComponent(state)}`,
  });
  return { id, asked, state, callback };
}

describe("Google's app", () => {
  it("is set in the console without an address, or pinned by the environment", async () => {
    const test = await start();
    expect((await setGoogle(test)).statusCode).toBe(204);
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/instance/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json<{ apps: unknown[] }>().apps).toContainEqual({
      service: "google",
      pinned: false,
      clientId: "client-1",
      hasSecret: true,
      url: "",
      callback: `${publicUrl}/api/integrations/google/callback`,
    });
    expect(listed.body).not.toContain("s3cret");
    const members = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(members.json<{ apps: string[] }>().apps).toEqual(["google"]);
    await test.close();
    running = undefined;
    const pinned = await start({
      NETHER_GOOGLE_CLIENT_ID: "client-env",
      NETHER_GOOGLE_CLIENT_SECRET: "s3cret",
    });
    const refused = await setGoogle(pinned);
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("NETHER_GOOGLE_CLIENT_ID and NETHER_GOOGLE_CLIENT_SECRET");
  });

  it("connects Google Drive with its own scope, asks on the page, and its relay refreshes and revokes", async () => {
    const google = await fakeGoogle();
    const test = await start({}, google.place);
    await setGoogle(test);
    // The token expires within the minute, so the relay's first request refreshes it.
    google.state.expiresIn = 30;
    const { id, asked, callback } = await connectGoogle(test, google, "google-drive");
    expect(asked.origin + asked.pathname).toBe(`${google.origin}/o/oauth2/v2/auth`);
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      client_id: "client-1",
      redirect_uri: `${publicUrl}/api/integrations/google/callback`,
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/drive.readonly",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.body).toContain(
      `Connect Google account <strong>${google.email}</strong> to <strong>Ada@Example.org</strong> on nether.example.org, for Google Drive?`,
    );
    const exchanged = Object.fromEntries(new URLSearchParams(google.heard[0]?.body));
    expect(exchanged).toMatchObject({
      client_id: "client-1",
      client_secret: "s3cret",
      grant_type: "authorization_code",
      code: "c0de",
      redirect_uri: `${publicUrl}/api/integrations/google/callback`,
    });
    // Drive was asked whom the token is before the page asked.
    expect(google.heard[1]).toMatchObject({
      path: "/drive/v3/about?fields=user",
      authorization: "Bearer gtok1",
    });
    const connected = await answer(test, id, callback.body, "connect");
    expect(connected.body).toContain(`Google Drive account ${google.email} is connected.`);
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    const [made] = listed.json<{ connections: { id: string }[] }>().connections;
    expect(made).toEqual({
      id: expect.any(String) as string,
      service: "google-drive",
      name: `Google Drive (${google.email})`,
      account: google.email,
      address: `${google.origin}/drive/v3/`,
      web: "drive.google.com",
      origins: [google.origin],
    });
    const connection = made?.id ?? "";
    const relay = () =>
      test.server.inject({
        method: "POST",
        url: `/api/integrations/connections/${connection}/fetch`,
        headers: bearer(test.token),
        payload: { url: "files/doc1?fields=name", method: "GET", headers: {}, as: "text" },
      });
    google.state.expiresIn = 3599;
    expect((await relay()).json()).toMatchObject({ status: 200 });
    const refreshed = google.heard.find((each) => each.body.includes("grant_type=refresh_token"));
    expect(Object.fromEntries(new URLSearchParams(refreshed?.body))).toMatchObject({
      refresh_token: "gref1",
      client_secret: "s3cret",
    });
    expect(google.heard.at(-1)?.authorization).toBe("Bearer gtok2");
    // Refused once, it refreshes again with the refresh token Google kept.
    google.state.refuseNext = true;
    expect((await relay()).json()).toMatchObject({ status: 200 });
    expect(google.heard.at(-1)?.authorization).toBe("Bearer gtok3");
    // Removed, its grant is revoked by its refresh token.
    const removed = await test.server.inject({
      method: "DELETE",
      url: `/api/integrations/connections/${connection}`,
      headers: bearer(test.token),
    });
    expect(removed.statusCode).toBe(204);
    expect(google.heard.at(-1)).toMatchObject({ path: "/revoke", body: "token=gref1" });
  });

  it("connects Google Calendar at its principal, checked by CalDAV, and revokes on Cancel", async () => {
    const google = await fakeGoogle();
    const test = await start({}, google.place);
    await setGoogle(test);
    const first = await connectGoogle(test, google, "google-calendar");
    expect(first.asked.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/calendar",
    );
    expect(first.callback.body).toContain("for Google Calendar?");
    expect(first.callback.body).toContain("never changes them");
    expect(google.heard[1]).toMatchObject({
      method: "PROPFIND",
      path: `/caldav/v2/${google.email}/user`,
    });
    const cancelled = await answer(test, first.id, first.callback.body, "cancel");
    expect(cancelled.body).toContain("Nothing was connected, and Google's token was revoked.");
    expect(google.heard.at(-1)).toMatchObject({ path: "/revoke", body: "token=gref1" });
    const second = await connectGoogle(test, google, "google-calendar");
    await answer(test, second.id, second.callback.body, "connect");
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(listed.json<{ connections: unknown[] }>().connections).toEqual([
      expect.objectContaining({
        service: "google-calendar",
        name: `Google Calendar (${google.email})`,
        address: `${google.origin}/caldav/v2/${google.email}/user`,
        web: "calendar.google.com",
      }),
    ]);
  });

  it("keeps nothing for an email Google did not verify, nor for a start of another app", async () => {
    const google = await fakeGoogle();
    const test = await start({}, google.place);
    await setGoogle(test);
    google.state.verified = false;
    const { id, callback } = await connectGoogle(test, google, "google-drive");
    expect(callback.statusCode).toBe(400);
    expect(callback.body).toContain("Google named no verified email for the account.");
    // Tokens that reach nothing are revoked at once.
    expect(google.heard.at(-1)).toMatchObject({ path: "/revoke", body: "token=gref1" });
    const status = await test.server.inject({
      method: "GET",
      url: `/api/integrations/starts/${id}`,
      headers: bearer(test.token),
    });
    expect(status.json()).toMatchObject({ status: "failed" });
    // A Google start's state is not GitHub's callback's to take.
    const started = await test.server.inject({
      method: "POST",
      url: "/api/integrations/google-calendar/start",
      headers: bearer(test.token),
    });
    const state =
      new URL(started.json<{ address: string }>().address).searchParams.get("state") ?? "";
    const elsewhere = await test.server.inject({
      method: "GET",
      url: `/api/integrations/github/callback?code=c0de&state=${encodeURIComponent(state)}`,
    });
    expect(elsewhere.statusCode).toBe(400);
    expect(elsewhere.body).toContain("This start has ended, or was answered already.");
    const { rows } = await test.db.query("SELECT count(*) AS count FROM integration_connections");
    expect(Number(rows[0]?.count)).toBe(0);
  });
});

/** Slack, as its OAuth v2 and Web API documentation show them: `ok` in every answer, and user tokens that rotate. */
async function fakeSlack() {
  const heard: {
    readonly path: string;
    readonly body: string;
    readonly authorization: string | undefined;
  }[] = [];
  let tokens = 0;
  let challenge = "";
  const state = { expiresIn: 43_200, refuseNext: false, install: false };
  const hookUrl = ["https://hooks.slack.com", "services", "T0123", "B0123", "s3cret"].join("/");
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    request.on("end", () => {
      const path = request.url ?? "";
      heard.push({ path, body: text, authorization: request.headers.authorization });
      const json = (value: unknown) =>
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (path === "/api/oauth.v2.access") {
        const form = Object.fromEntries(new URLSearchParams(text));
        if (form.client_secret !== "s3cret") return json({ ok: false, error: "invalid_client" });
        tokens++;
        const user = {
          access_token: `stok${String(tokens)}`,
          refresh_token: `sref${String(tokens)}`,
          expires_in: state.expiresIn,
          token_type: "user",
        };
        if (form.grant_type === "refresh_token") {
          // A rotating token's refresh token is spent once.
          if (form.refresh_token !== `sref${String(tokens - 1)}`) {
            return json({ ok: false, error: "invalid_refresh_token" });
          }
          return json({ ok: true, ...user });
        }
        if (
          createHash("sha256")
            .update(form.code_verifier ?? "")
            .digest("base64url") !== challenge
        ) {
          return json({ ok: false, error: "invalid_code_verifier" });
        }
        if (state.install) {
          // Add to Slack: a bot's token, and the address that posts to the channel picked.
          return json({
            ok: true,
            access_token: `btok${String(tokens)}`,
            token_type: "bot",
            scope: "incoming-webhook",
            team: { id: "T0123", name: "Acme" },
            incoming_webhook: { channel: "#launch", channel_id: "C0123", url: hookUrl },
          });
        }
        return json({ ok: true, app_id: "A0123", authed_user: { id: "U0123", ...user } });
      }
      if (path === "/api/auth.test") {
        return json({
          ok: true,
          url: "https://acme.slack.com/",
          team: "Acme",
          user: "ada",
          team_id: "T0123",
          user_id: "U0123",
        });
      }
      if (path === "/api/auth.revoke") return json({ ok: true, revoked: true });
      if (path.startsWith("/api/conversations.replies")) {
        if (state.refuseNext) {
          state.refuseNext = false;
          return json({ ok: false, error: "token_expired" });
        }
        return json({
          ok: true,
          messages: [{ ts: "1763373720.000100", text: "We ship on Friday." }],
        });
      }
      return json({ ok: false, error: "unknown_method" });
    });
  });
  fakes.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const place: SlackPlace = { authorize: `${origin}/oauth/v2/authorize`, api: `${origin}/api/` };
  return {
    origin,
    place,
    heard,
    state,
    hookUrl,
    setChallenge(value: string) {
      challenge = value;
    },
  };
}

describe("Slack's app", () => {
  it("connects a person by a user token, asks on the page, refreshes the rotating token and revokes it", async () => {
    const fake = await fakeSlack();
    const test = await start({}, undefined, fake.place);
    const set = await test.server.inject({
      method: "PUT",
      url: "/api/instance/integrations/slack",
      headers: bearer(test.token),
      payload: { clientId: "123.456", secret: "s3cret" },
    });
    expect(set.statusCode).toBe(204);
    const members = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    expect(members.json<{ apps: string[] }>().apps).toEqual(["slack"]);
    // The token expires within the minute, so the relay's first request refreshes it.
    fake.state.expiresIn = 30;
    const started = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack/start",
      headers: bearer(test.token),
    });
    expect(started.statusCode).toBe(201);
    const { id, address } = started.json<{ id: string; address: string }>();
    const asked = new URL(address);
    expect(asked.origin + asked.pathname).toBe(`${fake.origin}/oauth/v2/authorize`);
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      client_id: "123.456",
      redirect_uri: `${publicUrl}/api/integrations/slack/callback`,
      user_scope:
        "channels:history,groups:history,im:history,mpim:history,channels:read,groups:read,users:read",
      code_challenge_method: "S256",
    });
    expect(asked.searchParams.has("scope")).toBe(false);
    fake.setChallenge(asked.searchParams.get("code_challenge") ?? "");
    const state = asked.searchParams.get("state") ?? "";
    const callback = await test.server.inject({
      method: "GET",
      url: `/api/integrations/slack/callback?code=c0de&state=${encodeURIComponent(state)}`,
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.body).toContain(
      "Connect Slack account <strong>ada</strong> at acme.slack.com to <strong>Ada@Example.org</strong> on nether.example.org?",
    );
    expect(Object.fromEntries(new URLSearchParams(fake.heard[0]?.body))).toMatchObject({
      client_id: "123.456",
      client_secret: "s3cret",
      code: "c0de",
      redirect_uri: `${publicUrl}/api/integrations/slack/callback`,
    });
    expect(fake.heard[1]).toMatchObject({ path: "/api/auth.test", authorization: "Bearer stok1" });
    const connected = await answer(test, id, callback.body, "connect");
    expect(connected.body).toContain("Slack account ada is connected.");
    const listed = await test.server.inject({
      method: "GET",
      url: "/api/integrations",
      headers: bearer(test.token),
    });
    const [made] = listed.json<{ connections: { id: string }[] }>().connections;
    expect(made).toEqual({
      id: expect.any(String) as string,
      service: "slack",
      name: "Slack (acme)",
      account: "ada",
      address: `${fake.origin}/api/`,
      web: "acme.slack.com",
      origins: [fake.origin],
    });
    expect(listed.body).not.toContain("stok1");
    const relay = () =>
      test.server.inject({
        method: "POST",
        url: `/api/integrations/connections/${made?.id ?? ""}/fetch`,
        headers: bearer(test.token),
        payload: {
          url: "conversations.replies?channel=C0123&ts=1763373720.000100",
          method: "GET",
          headers: {},
          as: "text",
        },
      });
    fake.state.expiresIn = 43_200;
    expect((await relay()).json()).toMatchObject({ status: 200 });
    const refreshed = fake.heard.find((each) => each.body.includes("grant_type=refresh_token"));
    expect(Object.fromEntries(new URLSearchParams(refreshed?.body))).toMatchObject({
      refresh_token: "sref1",
      client_secret: "s3cret",
    });
    expect(fake.heard.at(-1)?.authorization).toBe("Bearer stok2");
    // Removed, its token is revoked at Slack.
    const removed = await test.server.inject({
      method: "DELETE",
      url: `/api/integrations/connections/${made?.id ?? ""}`,
      headers: bearer(test.token),
    });
    expect(removed.statusCode).toBe(204);
    expect(fake.heard.at(-1)).toMatchObject({
      path: "/api/auth.revoke",
      authorization: "Bearer stok2",
    });
  });

  it("is pinned by the environment, and keeps nothing on Cancel", async () => {
    const fake = await fakeSlack();
    const test = await start(
      { NETHER_SLACK_CLIENT_ID: "123.456", NETHER_SLACK_CLIENT_SECRET: "s3cret" },
      undefined,
      fake.place,
    );
    const refused = await test.server.inject({
      method: "PUT",
      url: "/api/instance/integrations/slack",
      headers: bearer(test.token),
      payload: { clientId: "x", secret: "y" },
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("NETHER_SLACK_CLIENT_ID and NETHER_SLACK_CLIENT_SECRET");
    const started = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack/start",
      headers: bearer(test.token),
    });
    const { id, address } = started.json<{ id: string; address: string }>();
    const asked = new URL(address);
    fake.setChallenge(asked.searchParams.get("code_challenge") ?? "");
    const callback = await test.server.inject({
      method: "GET",
      url: `/api/integrations/slack/callback?code=c0de&state=${encodeURIComponent(asked.searchParams.get("state") ?? "")}`,
    });
    const cancelled = await answer(test, id, callback.body, "cancel");
    expect(cancelled.body).toContain("Nothing was connected, and Slack's token was revoked.");
    expect(fake.heard.at(-1)).toMatchObject({
      path: "/api/auth.revoke",
      authorization: "Bearer stok1",
    });
    const { rows } = await test.db.query("SELECT count(*) AS count FROM integration_connections");
    expect(Number(rows[0]?.count)).toBe(0);
  });
});

describe("Add to Slack", () => {
  async function started(test: Test, fake: Awaited<ReturnType<typeof fakeSlack>>) {
    await test.server.inject({
      method: "PUT",
      url: "/api/instance/integrations/slack",
      headers: bearer(test.token),
      payload: { clientId: "123.456", secret: "s3cret" },
    });
    fake.state.install = true;
    const begun = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack-webhook/start",
      headers: bearer(test.token),
      payload: { workspace: test.workspaceId },
    });
    expect(begun.statusCode).toBe(201);
    const { id, address } = begun.json<{ id: string; address: string }>();
    const asked = new URL(address);
    fake.setChallenge(asked.searchParams.get("code_challenge") ?? "");
    const callback = await test.server.inject({
      method: "GET",
      url: `/api/integrations/slack/callback?code=c0de&state=${encodeURIComponent(asked.searchParams.get("state") ?? "")}`,
    });
    return { id, asked, callback };
  }

  it("asks for incoming-webhook, asks on the page, and makes a webhook of Slack's format", async () => {
    const fake = await fakeSlack();
    const test = await start({}, undefined, fake.place);
    const { id, asked, callback } = await started(test, fake);
    expect(asked.searchParams.get("scope")).toBe("incoming-webhook");
    expect(asked.searchParams.has("user_scope")).toBe(false);
    expect(callback.statusCode).toBe(200);
    expect(callback.body).toContain(
      "Post the notes changed in <strong>Team</strong> on nether.example.org to <strong>#launch</strong>, in Slack workspace Acme?",
    );
    expect(callback.body).toContain("never their text");
    const added = await answer(test, id, callback.body, "connect");
    expect(added.body).toContain("Notes changed there now post to #launch.");
    const listed = await test.server.inject({
      method: "GET",
      url: `/api/v1/workspaces/${test.workspaceId}/webhooks`,
      headers: bearer(test.token),
    });
    const [made] = listed.json<{ webhooks: { url: string; format: string; events: string[] }[] }>()
      .webhooks;
    expect(made).toMatchObject({
      url: "https://hooks.slack.com/services/T0123/B0123/\u2026",
      format: "slack",
      events: ["note.created", "note.updated", "note.deleted"],
    });
    expect(listed.body).not.toContain("s3cret");
    const { rows } = await test.db.query("SELECT url FROM webhooks");
    expect(rows[0]?.url).toBe(fake.hookUrl);
    const status = await test.server.inject({
      method: "GET",
      url: `/api/integrations/starts/${id}`,
      headers: bearer(test.token),
    });
    expect(status.json()).toMatchObject({ status: "connected" });
    // Its bot's token was neither kept nor revoked, as revoking it may remove the channel's address.
    expect(fake.heard.some((each) => each.path === "/api/auth.revoke")).toBe(false);
  });

  it("names its workspace, and Cancel keeps nothing and revokes the app's token", async () => {
    const fake = await fakeSlack();
    const test = await start({}, undefined, fake.place);
    const nameless = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack-webhook/start",
      headers: bearer(test.token),
      payload: {},
    });
    expect(nameless.statusCode).toBe(409);
    const { id, callback } = await started(test, fake);
    const missing = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack-webhook/start",
      headers: bearer(test.token),
      payload: {},
    });
    expect(missing.statusCode).toBe(400);
    const other = await test.server.inject({
      method: "POST",
      url: "/api/integrations/slack-webhook/start",
      headers: bearer(test.token),
      payload: { workspace: "00000000-0000-4000-8000-000000000000" },
    });
    expect(other.statusCode).toBe(404);
    const cancelled = await answer(test, id, callback.body, "cancel");
    expect(cancelled.body).toContain("Nothing was connected");
    expect(fake.heard.at(-1)).toMatchObject({
      path: "/api/auth.revoke",
      authorization: "Bearer btok1",
    });
    const { rows } = await test.db.query("SELECT count(*) AS count FROM webhooks");
    expect(Number(rows[0]?.count)).toBe(0);
  });
});
