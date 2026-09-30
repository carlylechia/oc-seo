import { describe, it, expect } from "vitest";
import {
  buildAuthUrl,
  createState,
  readConfig,
  SCOPES,
  OAuthError,
  exchangeCode,
  refreshAccessToken,
  fetchUserEmail,
} from "@/lib/gsc/oauth";
import { originFromProperty } from "@/lib/gsc/service";

const config = {
  clientId: "client-id",
  clientSecret: "client-secret",
  redirectUri: "http://localhost:3000/api/gsc/callback",
};

describe("SCOPES", () => {
  it("requests read-only access and nothing more", () => {
    // The whole security posture of this integration rests on never holding
    // write access to a client's Search Console property.
    expect(SCOPES).toContain("webmasters.readonly");
    expect(SCOPES).not.toContain("webmasters.modify");
    expect(SCOPES.split(" ")).toHaveLength(2);
  });
});

describe("readConfig", () => {
  it("returns the config when all values are set", () => {
    const result = readConfig({
      GOOGLE_CLIENT_ID: "a",
      GOOGLE_CLIENT_SECRET: "b",
      GOOGLE_REDIRECT_URI: "c",
    } as unknown as NodeJS.ProcessEnv);
    expect(result.clientId).toBe("a");
  });

  it("fails clearly when configuration is missing", () => {
    expect(() => readConfig({} as NodeJS.ProcessEnv)).toThrow(/GOOGLE_CLIENT_ID/);
  });
});

describe("createState", () => {
  it("produces a long, unique, URL-safe value", () => {
    const a = createState();
    const b = createState();
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("buildAuthUrl", () => {
  it("builds a consent flow that returns a refresh token", () => {
    const url = new URL(buildAuthUrl(config, "state-123"));

    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("access_type")).toBe("offline");
    // Without prompt=consent, a reconnect silently returns no refresh token and
    // the connection dies an hour later.
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("scope")).toBe(SCOPES);
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
  });
});

describe("exchangeCode", () => {
  it("returns tokens on success", async () => {
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({ access_token: "at", expires_in: 3600, refresh_token: "rt" }),
        { status: 200 },
      );

    const tokens = await exchangeCode(config, "code", fetchImpl as unknown as typeof fetch);
    expect(tokens.access_token).toBe("at");
    expect(tokens.refresh_token).toBe("rt");
  });

  it("surfaces the status code on failure", async () => {
    const fetchImpl = async () => new Response("bad", { status: 400 });
    await expect(
      exchangeCode(config, "code", fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/400/);
  });

  it("rejects a malformed token response", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ access_token: "at" }), { status: 200 });
    await expect(
      exchangeCode(config, "code", fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow();
  });
});

describe("refreshAccessToken", () => {
  it("keeps the supplied refresh token when Google omits it", async () => {
    // A refresh response has no refresh_token field. Losing it would silently
    // destroy the connection on the next refresh.
    const fetchImpl = async () =>
      new Response(JSON.stringify({ access_token: "new", expires_in: 3600 }), { status: 200 });

    const tokens = await refreshAccessToken(config, "existing-rt", fetchImpl as unknown as typeof fetch);
    expect(tokens.access_token).toBe("new");
    expect(tokens.refresh_token).toBe("existing-rt");
  });

  it("raises OAuthError on failure", async () => {
    const fetchImpl = async () => new Response("nope", { status: 401 });
    await expect(
      refreshAccessToken(config, "rt", fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(OAuthError);
  });
});

describe("fetchUserEmail", () => {
  it("returns the email when available", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ email: "a@b.com" }), { status: 200 });
    await expect(fetchUserEmail("at", fetchImpl as unknown as typeof fetch)).resolves.toBe("a@b.com");
  });

  it("returns null rather than failing the whole connection", async () => {
    // The email is informational only; it must not block a valid connection.
    const fetchImpl = async () => new Response("nope", { status: 500 });
    await expect(fetchUserEmail("at", fetchImpl as unknown as typeof fetch)).resolves.toBeNull();
  });
});

describe("originFromProperty", () => {
  it("maps a domain property to a site origin", () => {
    expect(originFromProperty("sc-domain:TechiaDigital.com")).toBe("https://techiadigital.com");
  });

  it("reduces a URL prefix to its origin", () => {
    expect(originFromProperty("https://example.com/blog/")).toBe("https://example.com");
  });
});