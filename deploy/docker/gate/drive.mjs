// The gate's driver (#312): runs inside the closed network, as a person's
// browser would on an air-gapped site, and signs in through Keycloak.
// gate.mjs starts it with the server's setup code from its log.
//
// It sets the server up; finds single sign-on and audit logs on by the
// environment alone; adds Keycloak as an OpenID Connect provider for
// corp.example; signs Grace in through it with the app's PKCE flow, by
// plain HTTP and Keycloak's own login form; and finds the sign-in in the
// audit log.
import { createHash, randomBytes } from "node:crypto";

const server = "http://server:3000";
const issuer = "http://keycloak:8080/realms/gate";
const code = process.env.NETHER_GATE_SETUP_CODE ?? "";
const admin = {
  name: "Ada",
  email: "ada@example.org",
  password: "a long password for the gate",
  workspace: "Team",
};
const grace = {
  username: "grace",
  email: "grace@corp.example",
  password: "a long password for the gate",
};

function check(condition, what) {
  if (!condition) throw new Error(`Failed: ${what}`);
  console.log(`ok - ${what}`);
}

async function waitFor(url, what) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Failed: ${what} did not answer in 3 minutes`);
}

async function call(method, path, { token, json } = {}) {
  return fetch(server + path, {
    method,
    headers: {
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(json === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
  });
}

/** A browser's cookies, by name, for Keycloak's login form. */
const jar = new Map();
function keep(answer) {
  for (const cookie of answer.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    const at = pair.indexOf("=");
    jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
}
const cookies = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

async function browse(url, init = {}) {
  const answer = await fetch(url, {
    ...init,
    redirect: "manual",
    headers: { ...init.headers, ...(jar.size === 0 ? {} : { cookie: cookies() }) },
  });
  keep(answer);
  return answer;
}

const base64url = (bytes) => Buffer.from(bytes).toString("base64url");

await waitFor(`${server}/health`, "the server");
await waitFor(`${issuer}/.well-known/openid-configuration`, "Keycloak's realm");
check(true, "the server and Keycloak answer on the closed network");

check(code !== "", "gate.mjs passed the setup code from the server's log");
const setup = await call("POST", "/api/setup", { json: { ...admin, code } });
check(setup.status === 201, "setup makes the admin account");
const { token } = await setup.json();

const features = (await (await call("GET", "/api/instance/features", { token })).json()).features;
const state = (name) => features.find((each) => each.feature === name);
check(
  state("sso")?.on === true && state("sso")?.pinned === "on",
  "single sign-on is on, pinned by NETHER_ENTERPRISE_SSO alone",
);
check(
  state("audit")?.on === true && state("audit")?.pinned === "on",
  "audit logs are on, pinned by NETHER_ENTERPRISE_AUDIT alone",
);

const added = await call("POST", "/api/admin/sso/providers", {
  token,
  json: {
    id: "keycloak",
    name: "Keycloak",
    domains: ["corp.example"],
    makeAccounts: true,
    oidc: { issuer, clientId: "nether", clientSecret: "gate-client-secret" },
  },
});
check(added.status === 201, `Keycloak is added for corp.example (${String(added.status)})`);

// The app's PKCE flow, as the web app starts it.
const verifier = base64url(randomBytes(32));
const challenge = base64url(createHash("sha256").update(verifier).digest());
const flow = await call("POST", "/api/sso/keycloak/flows", {
  json: { redirect: `${server}/?gate`, challenge },
});
check(flow.status === 201, `a sign-in through Keycloak starts (${String(flow.status)})`);
const { url } = await flow.json();
check(url.startsWith(`${issuer}/`), "it goes to Keycloak's realm on the closed network");

const login = await browse(url);
const page = await login.text();
// The page's one form, whichever theme draws it; its address is HTML-escaped.
const action = /<form\b[^>]*\baction="([^"]+)"/.exec(page)?.[1]?.replaceAll("&amp;", "&");
check(login.status === 200 && action !== undefined, "Keycloak shows its login form");

const signedIn = await browse(action, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    username: grace.username,
    password: grace.password,
    credentialId: "",
  }),
});
const callback = signedIn.headers.get("location") ?? "";
check(
  signedIn.status === 302 && callback.startsWith(`${server}/api/sso/keycloak/oidc/callback?`),
  "Keycloak takes Grace's password and sends her back to the server",
);

const back = await browse(callback);
const home = new URL(back.headers.get("location") ?? `${server}/?error=none`);
check(
  back.status === 302 && home.searchParams.get("code") !== null,
  `the server answers the app with a code (${home.searchParams.get("error") ?? "no error"})`,
);

const redeemed = await call("POST", "/api/sso/redeem", {
  json: { code: home.searchParams.get("code"), verifier },
});
check(redeemed.status === 201, `the app redeems it for a session (${String(redeemed.status)})`);
const session = await redeemed.json();
const me = await (await call("GET", "/api/me", { token: session.token })).json();
check(me.user?.email === grace.email, `the session is Grace's, ${String(me.user?.email)}`);

const log = await call(
  "GET",
  `/api/audit/events?${new URLSearchParams({ action: "session.signed_in", email: grace.email })}`,
  { token },
);
const { events } = await log.json();
const signIn = events.find(
  (event) => event.outcome === "success" && event.details?.method === "sso",
);
check(
  log.status === 200 && signIn !== undefined,
  "the audit log records Grace's sign-in, by single sign-on through Keycloak",
);
console.log("The gate's driver is done.");
