import { describe, expect, it } from "vitest";
import {
  GoogleRefused,
  type GooglePlace,
  checkConnection,
  codeFields,
  emailOfIdToken,
  google,
  googleAuthorizeUrl,
  googleConnection,
  googleTokens,
  identify,
  isGoogle,
  needsRefresh,
  readSecret,
  refreshFields,
  revokeGoogle,
  writeSecret,
} from "../src/index.ts";

// Google's OAuth and APIs, answered as Google's documentation shows them:
// its token endpoint's JSON, an ID token whose payload names the email,
// Drive's about, and Google Calendar's CalDAV principal. No test reaches
// Google.

/** An ID token shaped as Google's: a header, the claims, and a signature, each Base64URL. */
function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return [part({ alg: "RS256", typ: "JWT" }), part(claims), "c2lnbmF0dXJl"].join(".");
}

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

describe("Google's OAuth", () => {
  it("asks for one service's scope, a refresh token and consent, with PKCE", () => {
    const address = new URL(
      googleAuthorizeUrl({
        place: google,
        service: "google-drive",
        clientId: "client-1",
        redirect: "http://127.0.0.1:43123/back",
        state: "st4te",
        challenge: "ch4llenge",
      }),
    );
    expect(address.origin + address.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(address.searchParams)).toEqual({
      client_id: "client-1",
      redirect_uri: "http://127.0.0.1:43123/back",
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/drive.readonly",
      state: "st4te",
      code_challenge: "ch4llenge",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
    });
    const calendar = new URL(
      googleAuthorizeUrl({
        place: google,
        service: "google-calendar",
        clientId: "client-1",
        redirect: "https://nether.example.org/api/integrations/google/callback",
        state: "s",
        challenge: "c",
      }),
    );
    expect(calendar.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/calendar",
    );
    expect(isGoogle("google-calendar")).toBe(true);
    expect(isGoogle("github")).toBe(false);
  });

  it("reads the email of an ID token only when Google says it is verified", () => {
    expect(emailOfIdToken(idToken({ email: "ada@example.org", email_verified: true }))).toBe(
      "ada@example.org",
    );
    expect(emailOfIdToken(idToken({ email: "ada@example.org", email_verified: "true" }))).toBe(
      "ada@example.org",
    );
    expect(emailOfIdToken(idToken({ email: "ada@example.org" }))).toBeUndefined();
    expect(emailOfIdToken(idToken({ email_verified: true }))).toBeUndefined();
    expect(emailOfIdToken("not.a-token")).toBeUndefined();
    expect(emailOfIdToken(undefined)).toBeUndefined();
  });

  it("exchanges a code with the client's secret and the verifier, as a form", async () => {
    const fake = fakeFetch([
      () =>
        Response.json({
          access_token: "t0ken",
          expires_in: 3599,
          refresh_token: "r3fresh",
          scope: "openid email",
          token_type: "Bearer",
          id_token: idToken({ email: "ada@example.org", email_verified: true }),
        }),
    ]);
    const tokens = await googleTokens(
      google,
      client,
      codeFields("c0de", "http://127.0.0.1:43123/back", "v3rifier"),
      fake.fetch,
      1_000,
    );
    expect(tokens).toEqual({
      token: "t0ken",
      refresh: "r3fresh",
      expires: 1_000 + 3_599_000,
      email: "ada@example.org",
    });
    expect(fake.sent[0]?.url).toBe("https://oauth2.googleapis.com/token");
    expect(fake.sent[0]?.method).toBe("POST");
    expect(fake.sent[0]?.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(fake.sent[0]?.body))).toEqual({
      client_id: "client-1",
      client_secret: "s3cret",
      grant_type: "authorization_code",
      code: "c0de",
      redirect_uri: "http://127.0.0.1:43123/back",
      code_verifier: "v3rifier",
    });
  });

  it("refreshes without a new refresh token, and says why Google gave none", async () => {
    const fake = fakeFetch([
      () => Response.json({ access_token: "t0ken-2", expires_in: 3599 }),
      () =>
        Response.json(
          { error: "invalid_grant", error_description: "Token has been expired or revoked." },
          { status: 400 },
        ),
      () => new Response("down", { status: 503 }),
    ]);
    expect(await googleTokens(google, client, refreshFields("r3fresh"), fake.fetch, 0)).toEqual({
      token: "t0ken-2",
      expires: 3_599_000,
    });
    expect(Object.fromEntries(new URLSearchParams(fake.sent[0]?.body))).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "r3fresh",
    });
    const refused = await googleTokens(google, client, refreshFields("r3fresh"), fake.fetch).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(GoogleRefused);
    expect(refused).toMatchObject({
      error: "invalid_grant",
      message: "Google gave no token: Token has been expired or revoked.",
    });
    await expect(
      googleTokens(google, client, refreshFields("r3fresh"), fake.fetch),
    ).rejects.toThrow("Google gave no token: it answered 503.");
  });

  it("revokes the refresh token, which ends the grant, else the token", async () => {
    const fake = fakeFetch([() => new Response(""), () => new Response("")]);
    await revokeGoogle(google, { token: "t0ken", refresh: "r3fresh" }, fake.fetch);
    await revokeGoogle(google, { token: "t0ken" }, fake.fetch);
    await revokeGoogle(google, {}, fake.fetch);
    expect(fake.sent.map((each) => `${each.url} ${each.body ?? ""}`)).toEqual([
      "https://oauth2.googleapis.com/revoke token=r3fresh",
      "https://oauth2.googleapis.com/revoke token=t0ken",
    ]);
  });

  it("refreshes a token a minute before it expires, and only one that refreshes", () => {
    expect(needsRefresh({ token: "t", refresh: "r", expires: 100_000 }, 30_000)).toBe(false);
    expect(needsRefresh({ token: "t", refresh: "r", expires: 100_000 }, 40_000)).toBe(true);
    expect(needsRefresh({ token: "t", expires: 100_000 }, 200_000)).toBe(false);
    expect(needsRefresh({ token: "t", refresh: "r" }, 200_000)).toBe(false);
  });

  it("keeps the person's own client with the token, on the desktop", () => {
    const secret = {
      token: "t",
      refresh: "r",
      expires: 5,
      clientId: "client-1",
      clientSecret: "s",
    };
    expect(readSecret(writeSecret(secret))).toEqual(secret);
    expect(readSecret(JSON.stringify({ clientId: 3 }))).toEqual({});
  });
});

describe("Google connections", () => {
  const place: GooglePlace = {
    ...google,
    calendar: "https://caldav.google.test/caldav/v2/",
    drive: "https://drive.google.test/drive/v3/",
  };

  it("reach a calendar's principal at Google's CalDAV, or Drive's API, named by their account", () => {
    expect(
      googleConnection({
        id: "g1",
        name: "",
        service: "google-calendar",
        account: "ada@example.org",
      }),
    ).toEqual({
      id: "g1",
      service: "google-calendar",
      name: "Google Calendar (ada@example.org)",
      account: "ada@example.org",
      address: "https://apidata.googleusercontent.com/caldav/v2/ada@example.org/user",
      web: "calendar.google.com",
      origins: ["https://apidata.googleusercontent.com"],
    });
    expect(
      googleConnection({ id: "g2", name: " Work ", service: "google-drive", account: "a@b.c" }),
    ).toMatchObject({
      name: "Work",
      address: "https://www.googleapis.com/drive/v3/",
      web: "drive.google.com",
      origins: ["https://www.googleapis.com"],
    });
    // A path's part is escaped but for the email's @.
    expect(
      googleConnection({
        id: "g3",
        name: "",
        service: "google-calendar",
        account: "a+b/c@example.org",
        place,
      }).address,
    ).toBe("https://caldav.google.test/caldav/v2/a%2Bb%2Fc@example.org/user");
  });

  it("check Drive by about's user, learning its email", async () => {
    const connection = googleConnection({
      id: "g2",
      name: "",
      service: "google-drive",
      account: "",
    });
    const fake = fakeFetch([
      () => Response.json({ user: { displayName: "Ada", emailAddress: "ada@example.org" } }),
      () => new Response("", { status: 401 }),
      () => Response.json({}),
    ]);
    const check = () => identify(connection, { token: "t0ken" }, fake.fetch, false);
    expect(await check()).toEqual({ account: "ada@example.org" });
    expect(fake.sent[0]).toMatchObject({
      url: "https://www.googleapis.com/drive/v3/about?fields=user",
      headers: { authorization: "Bearer t0ken" },
    });
    expect(await check()).toEqual({ problem: { problem: "unauthorized" } });
    expect(await check()).toEqual({ problem: { problem: "status", status: 200 } });
  });

  it("check a calendar by its principal at Google's CalDAV, as the token's email", async () => {
    const connection = googleConnection({
      id: "g1",
      name: "",
      service: "google-calendar",
      account: "ada@example.org",
    });
    const fake = fakeFetch([
      () => new Response("<multistatus/>", { status: 207 }),
      () => new Response("", { status: 403 }),
      () => new Response("", { status: 404 }),
    ]);
    const check = () => identify(connection, { token: "t0ken" }, fake.fetch, false);
    expect(await check()).toEqual({ account: "ada@example.org" });
    expect(fake.sent[0]).toMatchObject({
      url: "https://apidata.googleusercontent.com/caldav/v2/ada@example.org/user",
      method: "PROPFIND",
      headers: { authorization: "Bearer t0ken", depth: "0" },
    });
    expect(await check()).toEqual({ problem: { problem: "unauthorized" } });
    expect(await checkConnection(connection, { token: "t0ken" }, fake.fetch, false)).toEqual({
      problem: "status",
      status: 404,
    });
    // A token that named no email reaches no calendar.
    expect(
      await identify({ ...connection, account: "" }, { token: "t0ken" }, fake.fetch, false),
    ).toEqual({ problem: { problem: "unauthorized" } });
  });
});
