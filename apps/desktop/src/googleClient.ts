// Google on the desktop with no server (ADR 0090): the person's own OAuth
// client, of the Desktop type, whose ID and secret they paste, since Google
// gives people no tokens of their own. The app connects as RFC 8252 has a
// native app do: the system's browser asks the person at Google, which
// sends it back to the app's loopback address with a code, exchanged with
// the PKCE verifier through Go's fetch. The client stays with the token in
// the keychain, as the app refreshes the token itself.
import {
  type ConnectionSecret,
  type GooglePlace,
  type GoogleService,
  codeFields,
  google,
  googleAuthorizeUrl,
  googleTokens,
  revokeGoogle,
} from "@nether/integrations";
import { t } from "./messages.ts";
import { type LoopbackWait, pkce } from "./server.ts";

/** What connecting with the person's own client needs. */
export interface OwnClient {
  readonly service: GoogleService;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly loopback: LoopbackWait;
  /** Opens Google in the system's browser, where the loopback does not open it itself. */
  readonly openUrl: (url: string) => Promise<void>;
  /** Go's fetch, which needs no CORS. */
  readonly fetch: typeof fetch;
  readonly place?: GooglePlace;
}

function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Connects with the person's own client: their consent in the browser, the
 * code back at the loopback, the state checked, the code exchanged with
 * the verifier. Gives the secret to keep, with the client, and the email
 * Google's ID token named.
 */
export async function connectOwnClient(
  given: OwnClient,
): Promise<{ readonly secret: ConnectionSecret; readonly email: string }> {
  const place = given.place ?? google;
  const { loopback } = given;
  try {
    const { verifier, challenge } = await pkce();
    const state = randomState();
    const address = googleAuthorizeUrl({
      place,
      service: given.service,
      clientId: given.clientId,
      redirect: loopback.redirect,
      state,
      challenge,
    });
    await (loopback.open ?? given.openUrl)(address);
    const query = await loopback.wait();
    if (query.error !== undefined) {
      throw new Error(
        query.error === "access_denied"
          ? t("googleDenied")
          : t("googleFailed", { error: query.error }),
      );
    }
    if (query.state !== state) throw new Error(t("googleWrongState"));
    const code = query.code ?? "";
    if (code === "") throw new Error(t("googleDenied"));
    const client = { id: given.clientId, secret: given.clientSecret };
    const tokens = await googleTokens(
      place,
      client,
      codeFields(code, loopback.redirect, verifier),
      given.fetch,
    );
    const secret: ConnectionSecret = {
      token: tokens.token,
      ...(tokens.refresh === undefined ? {} : { refresh: tokens.refresh }),
      ...(tokens.expires === undefined ? {} : { expires: tokens.expires }),
      clientId: given.clientId,
      clientSecret: given.clientSecret,
    };
    if (tokens.email === undefined) {
      // Tokens that name no one are given back at once.
      await revokeGoogle(place, secret, given.fetch).catch(() => undefined);
      throw new Error(t("googleNoEmail"));
    }
    return { secret, email: tokens.email };
  } finally {
    await loopback.close();
  }
}
