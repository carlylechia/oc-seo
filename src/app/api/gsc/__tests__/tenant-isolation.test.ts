import { describe, expect, it, vi, beforeEach } from "vitest";

/**
 * Tenant isolation at the route boundary.
 *
 * These tests pin the three GSC fixes that closed live data leaks: the
 * callback status endpoint answered anyone, the account list answered every
 * signed-in user with the whole platform's accounts, and the property
 * endpoints spent any account id handed to them. Each test drives the real
 * handler with the session and database mocked at the module boundary, so
 * what is proven is the *wiring* — that this route checks this caller
 * before touching that data.
 */

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(),
  getCurrentUser: vi.fn(),
  requireSession: vi.fn(),
  getCurrentPlan: vi.fn(),
  getAccountSummary: vi.fn(),
  isOperator: vi.fn(),
  loadOwnedSite: vi.fn(),
  loadOwnedSiteIds: vi.fn(),
  claimSite: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    propertyAccess: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    googleAccount: { findUnique: vi.fn() },
    queryPerformance: { count: vi.fn() },
  },
}));

import { getSession, isOperator, loadOwnedSite } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { POST as callbackStatus } from "@/app/api/gsc/callback/route";
import { GET as propertiesGet, PUT as propertiesPut } from "@/app/api/gsc/properties/route";

const mockedSession = vi.mocked(getSession);
const mockedIsOperator = vi.mocked(isOperator);
const mockedLoadOwnedSite = vi.mocked(loadOwnedSite);
const mockedAccess = vi.mocked(prisma.propertyAccess);

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost:3000/api/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedIsOperator.mockResolvedValue(false);
});

describe("POST /api/gsc/callback", () => {
  it("answers 401 with no session, before any database read", async () => {
    mockedSession.mockResolvedValue(null);

    const response = await callbackStatus(jsonRequest({ siteId: "abc" }));

    expect(response.status).toBe(401);
    expect(mockedAccess.findUnique).not.toHaveBeenCalled();
  });

  it("answers 404 for a site the caller does not own", async () => {
    mockedSession.mockResolvedValue({
      user: { id: "user-a", email: "a@example.com" },
    } as never);
    mockedLoadOwnedSite.mockResolvedValue(null);

    const response = await callbackStatus(jsonRequest({ siteId: "site-other" }));

    expect(response.status).toBe(404);
    expect(mockedAccess.findUnique).not.toHaveBeenCalled();
  });
});

describe("GET /api/gsc/properties?mode=accounts", () => {
  function authedAs(userId: string) {
    mockedSession.mockResolvedValue({
      user: { id: userId, email: `${userId}@example.com` },
    } as never);
  }

  function getAccounts() {
    return propertiesGet(
      new Request("http://localhost:3000/api/gsc/properties?mode=accounts"),
    );
  }

  it("returns only accounts reaching the caller's own sites", async () => {
    authedAs("user-a");
    mockedAccess.findMany.mockResolvedValue([
      {
        siteId: "site-1",
        propertyUrl: "sc-domain:a.com",
        grantedAt: new Date(),
        site: { origin: "https://a.com" },
        account: {
          id: "acct-a",
          email: "agency-a@gmail.com",
          connectedAt: new Date(),
          lastUsedAt: null,
          lastError: null,
        },
      },
    ] as never);

    const response = await getAccounts();
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      accounts: Array<{ id: string; properties: unknown[] }>;
    };
    expect(body.accounts.map((account) => account.id)).toEqual(["acct-a"]);
    expect(body.accounts[0]?.properties).toHaveLength(1);
  });

  it("returns nothing when none of the platform's accounts touch your sites", async () => {
    authedAs("user-b");
    mockedAccess.findMany.mockResolvedValue([]);

    const response = await getAccounts();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { accounts: unknown[] }).accounts).toEqual([]);
  });
});

describe("PUT /api/gsc/properties", () => {
  function authedAs(userId: string) {
    mockedSession.mockResolvedValue({
      user: { id: userId, email: `${userId}@example.com` },
    } as never);
  }

  it("404s on an account with no link to the caller's sites", async () => {
    authedAs("user-a");
    mockedAccess.findFirst.mockResolvedValue(null);

    const response = await propertiesPut(jsonRequest({ accountId: "acct-stranger" }));

    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.available).toBeUndefined();
  });
});
