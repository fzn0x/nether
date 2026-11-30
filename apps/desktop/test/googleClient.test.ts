// Google on the desktop with no server (ADR 0090): the person's own client
// connects by loopback with PKCE, its state checked; the hub refreshes its
// token before it expires and once more after a 401, once for requests at
// once, and revokes it when the connection is removed. Google is a fake
// answering as its documentation shows; no test reaches it.
import {
  type GooglePlace,
  type KeptConnection,
  google,
  googleConnection,
  readSecret,
} from "@nether/integrations";
import { describe, expect, it } from "vitest";
import type { ConnectionStore } from "../src/backend.ts";
import { ConnectionsHub } from "../src/connections.ts";
import { checkText, connectionLine, deviceOnly, hasForm } from "../src/ConnectionsSettings.tsx";
import { connectOwnClient } from "../src/googleClient.ts";

const place: GooglePlace = {
  authorize: "https://accounts.google.test/o/oauth2/v2/auth",
  token: "https://oauth2.google.test/token",
  revoke: "https://oauth2.google.test/revoke",
  calendar: "https://caldav.google.test/caldav/v2/",
  drive: "https://drive.google.test/drive/v3/",
};

/** An ID token shaped as Google's, its claims in its middle part. */
function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return [part({ alg: "RS256" }), part(claims), "c2ln"].join(".");
}

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly authorization: string | null;
  readonly body: string;
}

/** Connections kept in memory, sent through a fetch that answers by address. */
function googleStore(answer: (sent: Sent) => Response | Promise<Response>) {
  let kept: KeptConnection[] = [];
  const secrets = new Map<string, string>();
  const sent: Sent[] = [];
  const store: ConnectionStore = {
    list: () => Promise.resolve(kept.map((each) => ({ ...each }))),
    save(connection) {
      const made = connection.id === "" ? { ...connection, id: "g1" } : connection;
      kept = [...kept.filter((each) => each.id !== made.id), made];
      return Promise.resolve(made);
    },
    setSecret(id, secret) {
      secrets.set(id, secret);
      return Promise.resolve();
    },
    secret: (id) => Promise.resolve(secrets.get(id) ?? ""),
    remove(id) {
      kept = kept.filter((each) => each.id !== id);
      secrets.delete(id);
      return Promise.resolve();
    },
    fetch: async (input, init) => {
      const each: Sent = {
        url: input instanceof URL ? input.href : typeof input === "string" ? input : input.url,
        method: init?.method ?? "GET",
        authorization: new Headers(init?.headers).get("authorization"),
        body: typeof init?.body === "string" ? init.body : "",
      };
      sent.push(each);
      return answer(each);
    },
    http: false,
  };
  return { store, secrets, sent };
}

describe("connecting with the person's own Google client", () => {
  it("asks at Google with PKCE, checks the state, and keeps the client with the token", async () => {
    const opened: string[] = [];
    let closed = 0;
    const { store, sent } = googleStore(() =>
      Response.json({
        access_token: "t0ken",
        refresh_token: "r3fresh",
        expires_in: 3599,
        id_token: idToken({ email: "ada@example.org", email_verified: true }),
      }),
    );
    const { secret, email } = await connectOwnClient({
      service: "google-drive",
      clientId: "client-1",
      clientSecret: "s3cret",
      place,
      fetch: store.fetch,
      openUrl: (url) => {
        opened.push(url);
        return Promise.resolve();
      },
      loopback: {
        redirect: "http://127.0.0.1:43123/back",
        // Google sends the browser back with the state it was given.
        wait: () =>
          Promise.resolve({
            code: "c0de",
            state: new URL(opened[0] ?? "").searchParams.get("state") ?? "",
          }),
        close: () => {
          closed++;
          return Promise.resolve();
        },
      },
    });
    expect(email).toBe("ada@example.org");
    expect(secret).toMatchObject({
      token: "t0ken",
      refresh: "r3fresh",
      clientId: "client-1",
      clientSecret: "s3cret",
    });
    const asked = new URL(opened[0] ?? "");
    expect(asked.origin + asked.pathname).toBe(place.authorize);
    expect(asked.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:43123/back");
    expect(asked.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/drive.readonly",
    );
    const form = Object.fromEntries(new URLSearchParams(sent[0]?.body));
    expect(form).toMatchObject({
      client_id: "client-1",
      client_secret: "s3cret",
      code: "c0de",
      redirect_uri: "http://127.0.0.1:43123/back",
      grant_type: "authorization_code",
    });
    // The verifier's hash is the challenge Google was given.
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(form.code_verifier ?? ""),
    );
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(asked.searchParams.get("code_challenge")).toBe(challenge);
    expect(closed).toBe(1);
  });

  it("refuses another state, Google's refusal, and tokens that name no verified email", async () => {
    const { store, sent } = googleStore((each) =>
      each.url === place.token
        ? Response.json({
            access_token: "t0ken",
            refresh_token: "r3fresh",
            id_token: idToken({ email: "ada@example.org" }),
          })
        : new Response(""),
    );
    const connect = (query: Record<string, string>) =>
      connectOwnClient({
        service: "google-calendar",
        clientId: "client-1",
        clientSecret: "s3cret",
        place,
        fetch: store.fetch,
        openUrl: () => Promise.resolve(),
        loopback: {
          redirect: "http://127.0.0.1:43123/back",
          wait: () => Promise.resolve(query),
          close: () => Promise.resolve(),
        },
      });
    await expect(connect({ code: "c0de", state: "other" })).rejects.toThrow(
      "Google's answer is not the one this app asked for.",
    );
    await expect(connect({ error: "access_denied" })).rejects.toThrow("Google gave no access.");
    await expect(connect({ error: "admin_policy_enforced" })).rejects.toThrow(
      "Google sent back admin_policy_enforced.",
    );
    expect(sent).toEqual([]);
    // A state that matches, then an ID token whose email Google did not verify: given back at once.
    let opened = "";
    const unverified = connectOwnClient({
      service: "google-calendar",
      clientId: "client-1",
      clientSecret: "s3cret",
      place,
      fetch: store.fetch,
      openUrl: (url) => {
        opened = url;
        return Promise.resolve();
      },
      loopback: {
        redirect: "http://127.0.0.1:43123/back",
        wait: () =>
          Promise.resolve({ code: "c0de", state: new URL(opened).searchParams.get("state") ?? "" }),
        close: () => Promise.resolve(),
      },
    });
    await expect(unverified).rejects.toThrow("Google named no verified email for the account.");
    expect(
      sent.map((each) => `${each.url} ${each.body.startsWith("token=") ? each.body : ""}`),
    ).toEqual([`${place.token} `, `${place.revoke} token=r3fresh`]);
  });
});

describe("ConnectionsHub, with the person's own Google client", () => {
  const drive = () =>
    googleConnection({
      id: "",
      name: "",
      service: "google-drive",
      account: "ada@example.org",
      place,
    });
  const request = {
    connection: "g1",
    url: "files/doc1",
    method: "GET" as const,
    headers: {},
    as: "text" as const,
  };

  it("refreshes a token about to expire, once for requests at once, and keeps it", async () => {
    let tokens = 1;
    const { store, secrets, sent } = googleStore((each) => {
      if (each.url === place.token) {
        tokens++;
        return Response.json({ access_token: `t0ken-${String(tokens)}`, expires_in: 3599 });
      }
      return Response.json({ id: "doc1" });
    });
    const hub = new ConnectionsHub(store, place);
    await hub.add(drive(), {
      token: "t0ken-1",
      refresh: "r3fresh",
      expires: Date.now() + 10_000,
      clientId: "client-1",
      clientSecret: "s3cret",
    });
    const host = hub.host(
      () => undefined,
      () => Promise.resolve(false),
    );
    const signal = new AbortController().signal;
    const answers = await Promise.all([host.fetch(request, signal), host.fetch(request, signal)]);
    expect(answers.map((each) => each.status)).toEqual([200, 200]);
    expect(sent.filter((each) => each.url === place.token)).toHaveLength(1);
    expect(Object.fromEntries(new URLSearchParams(sent[0]?.body))).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "r3fresh",
      client_id: "client-1",
      client_secret: "s3cret",
    });
    expect(
      sent.filter((each) => each.url !== place.token).map((each) => each.authorization),
    ).toEqual(["Bearer t0ken-2", "Bearer t0ken-2"]);
    // Google kept its refresh token, and the client stays with it.
    expect(readSecret(secrets.get("g1"))).toMatchObject({
      token: "t0ken-2",
      refresh: "r3fresh",
      clientId: "client-1",
    });
  });

  it("refreshes once more after a 401, and revokes the grant when removed", async () => {
    let refused = true;
    const { store, sent } = googleStore((each) => {
      if (each.url === place.token)
        return Response.json({ access_token: "t0ken-2", expires_in: 3599 });
      if (each.url === place.revoke) return new Response("");
      if (refused) {
        refused = false;
        return Response.json({ error: { code: 401 } }, { status: 401 });
      }
      return Response.json({ id: "doc1" });
    });
    const hub = new ConnectionsHub(store, place);
    await hub.add(drive(), {
      token: "t0ken-1",
      refresh: "r3fresh",
      expires: Date.now() + 3_600_000,
      clientId: "client-1",
      clientSecret: "s3cret",
    });
    const host = hub.host(
      () => undefined,
      () => Promise.resolve(false),
    );
    expect((await host.fetch(request, new AbortController().signal)).status).toBe(200);
    expect(sent.map((each) => each.authorization ?? each.url)).toEqual([
      "Bearer t0ken-1",
      place.token,
      "Bearer t0ken-2",
    ]);
    await hub.remove({ id: "g1", where: "device" });
    expect(sent.at(-1)).toMatchObject({ url: place.revoke, body: "token=r3fresh" });
    expect(await hub.list()).toEqual([]);
  });

  it("sends a token with no client to refresh it as it is", async () => {
    const { store, sent } = googleStore(() => Response.json({ id: "doc1" }, { status: 401 }));
    const hub = new ConnectionsHub(store, place);
    await hub.add(drive(), { token: "t0ken-1", refresh: "r3fresh", expires: 0 });
    const host = hub.host(
      () => undefined,
      () => Promise.resolve(false),
    );
    expect((await host.fetch(request, new AbortController().signal)).status).toBe(401);
    expect(sent).toHaveLength(1);
  });
});

describe("the Connections tab's words for Google", () => {
  it("say which service a connection is, and why Google refused it", () => {
    expect(
      connectionLine(
        googleConnection({
          id: "g1",
          name: "",
          service: "google-calendar",
          account: "ada@example.org",
          place: google,
        }),
      ),
    ).toBe("Google Calendar. As ada@example.org.");
    expect(connectionLine({ ...drive(), id: "g2" })).toBe("Google Drive. As ada@example.org.");
    expect(checkText({ problem: "status", status: 404 }, "google-drive")).toBe(
      "Google answered 404.",
    );
    expect(checkText({ problem: "unauthorized" }, "google-calendar")).toContain(
      "Google refused the token.",
    );
    expect([hasForm("google-calendar"), hasForm("google-drive"), hasForm(undefined)]).toEqual([
      true,
      true,
      false,
    ]);
    expect([deviceOnly("google-drive"), deviceOnly("github"), deviceOnly("caldav")]).toEqual([
      true,
      true,
      false,
    ]);
  });

  function drive() {
    return googleConnection({
      id: "",
      name: "",
      service: "google-drive",
      account: "ada@example.org",
      place,
    });
  }
});
