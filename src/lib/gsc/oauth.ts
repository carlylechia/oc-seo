import { randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Google OAuth 2.0 for Search Console.
 *
 * Only two scopes are requested, and only the minimum viable set is used:
 *
 * - `webmasters.readonly` — the sole scope that grants Search Console data.
 *   There is no narrower read scope; this is Google's design, not ours.
 * - `userinfo.email` — used once, to record which account authorised the
 *   connection so the person who connected it can identify it later. It is not
 *   used for anything else.
 *
 * Both are read-only. We never request write access to a client's Search
 * Console property, because a tool that reads performance data has no business
 * being able to alter it.
 */

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export const SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

export const TokenResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().positive(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});
export type TokenResponse = z.infer<typeof TokenResponseSchema>;

export class OAuthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

export interface ClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Read and validate client configuration from the environment. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): ClientConfig {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  const redirectUri = env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new OAuthError(
      "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI must all be set.",
    );
  }

  return { clientId, clientSecret, redirectUri };
}

/**
 * Generate a `state` value for CSRF protection.
 *
 * The callback must echo this back; without it an attacker could trick a user
 * into connecting the attacker's Search Console account.
 */
export function createState(): string {
  return randomBytes(24).toString("base64url");
}

/** Build the URL the user is sent to in order to grant access. */
export function buildAuthUrl(config: ClientConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: SCOPES,
    state,
    access_type: "offline",
    // Without this, Google only returns a refresh token on the very first
    // consent. Reconnecting later would silently produce a connection that
    // cannot refresh.
    prompt: "consent",
    include_granted_scopes: "true",
  });

  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

async function postForm(
  endpoint: string,
  body: URLSearchParams,
  fetchImpl: typeof fetch,
): Promise<Response> {
  return fetchImpl(endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}

/** Exchange an authorization code for tokens. */
export async function exchangeCode(
  config: ClientConfig,
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenResponse> {
  const response = await postForm(
    TOKEN_ENDPOINT,
    new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
    fetchImpl,
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new OAuthError(
      `Could not exchange authorization code (${response.status}). ${detail.slice(0, 300)}`,
      response.status,
    );
  }

  return TokenResponseSchema.parse(await response.json());
}

/** Exchange a refresh token for a fresh access token. */
export async function refreshAccessToken(
  config: ClientConfig,
  refreshToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenResponse> {
  const response = await postForm(
    TOKEN_ENDPOINT,
    new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
    }),
    fetchImpl,
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new OAuthError(
      `Could not refresh access token (${response.status}). ${detail.slice(0, 300)}`,
      response.status,
    );
  }

  // A refresh response omits `refresh_token`; the caller keeps the existing one.
  return TokenResponseSchema.parse({ ...(await response.json()), refresh_token: refreshToken });
}

/** Fetch the email of the account that granted access. */
export async function fetchUserEmail(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const response = await fetchImpl(USERINFO_ENDPOINT, {
    headers: { authorization: `Bearer ${accessToken}` },
  });

  // Not fatal: the email is informational, and a failure here must not block a
  // connection that is otherwise valid.
  if (!response.ok) return null;

  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload !== "object" || payload === null) return null;

  const email = (payload as Record<string, unknown>).email;
  return typeof email === "string" ? email : null;
}

export const ENDPOINTS = {
  AUTH_ENDPOINT,
  TOKEN_ENDPOINT,
  USERINFO_ENDPOINT,
  SEARCH_ANALYTICS: "https://searchconsole.googleapis.com/webmasters/v3/sites",
  SEARCH_ANALYTICS_QUERY:
    "https://searchconsole.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query",
} as const;