// OAuth with the admin's own apps (ADR 0090), against a fake GitHub on the
// loopback address, at an Enterprise Server's paths, answering as GitHub's
// documentation shows: the console's app, its secret sealed and never
// shown; a start with its state and PKCE challenge; the callback taken
// once, its code exchanged with the client's secret and the verifier, and
// a page that asks before anything is kept; Connect keeping the
// connection, Cancel and ten minutes unanswered revoking the token; the
// relay refreshing a token that expires, and once more after a 401; and a
// removed connection's token revoked.
import { createHash } from "node:crypto";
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

async function start(env: Record<string, string> = {}): Promise<Test> {
  running = await startServer({
    env: {
      NETHER_SECRET_KEY: Buffer.alloc(32, 8).toString("base64"),
      NETHER_INTEGRATIONS_PRIVATE: "loopback",
      NETHER_PUBLIC_URL: publicUrl,
      ...env,
    },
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
