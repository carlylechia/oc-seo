import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The account lifecycle guards: creating an account, and refusing to destroy
 * one.
 *
 * Deletion is the only operation in this product where a superadmin can
 * irreversibly destroy another person's work, so the refusals are pinned here
 * rather than left to the UI. The three that matter — never the superadmin,
 * never yourself, never the last admin — are the difference between "an
 * operator made a mistake" and "nobody can ever get back in".
 *
 * Prisma is mocked. What is under test is the decision logic and the order the
 * refusals happen in, not Prisma's own semantics.
 */

const prismaMock = {
  user: {
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
  site: { count: vi.fn() },
  crawlRun: { count: vi.fn() },
  strategyReport: { count: vi.fn() },
  propertyAccess: { count: vi.fn() },
};

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));

const ORIGINAL = process.env.SUPERADMIN_EMAIL;

beforeEach(() => {
  process.env.SUPERADMIN_EMAIL = "techiacourses@gmail.com";
  for (const model of Object.values(prismaMock)) {
    for (const fn of Object.values(model)) fn.mockReset();
  }
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SUPERADMIN_EMAIL;
  else process.env.SUPERADMIN_EMAIL = ORIGINAL;
});

const { deleteUser, describeUserDeletion, createUser } = await import("@/lib/admin/accounts");

/** A plain customer with no data and two sites' worth of counts. */
function stubInventory(
  overrides: Partial<{
    email: string;
    isAdmin: boolean;
    isSuperadmin: boolean;
    adminTotal: number;
  }> = {},
) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: "u1",
    email: overrides.email ?? "customer@example.com",
    name: "Customer",
    plan: "trial",
    isAdmin: overrides.isAdmin ?? false,
    _count: { sessions: 1, upgradeRequests: 0 },
  });
  prismaMock.user.count.mockResolvedValue(overrides.adminTotal ?? 2);
  prismaMock.site.count.mockResolvedValue(0);
  prismaMock.crawlRun.count.mockResolvedValue(0);
  prismaMock.strategyReport.count.mockResolvedValue(0);
  prismaMock.propertyAccess.count.mockResolvedValue(0);
  return {
    email: overrides.email ?? "customer@example.com",
    isAdmin: overrides.isAdmin ?? false,
    isSuperadmin: overrides.isSuperadmin ?? false,
  };
}

/**
 * The `data` Prisma was called with, for assertions.
 *
 * Read through a helper rather than `mock.calls[0][0].data` inline because the
 * mock is untyped and indexing it directly trips
 * `noUncheckedIndexedAccess`. One assertion of "there was exactly one call"
 * per test is better than three `!`s.
 */
function createdData() {
  const call = prismaMock.user.create.mock.calls[0];
  if (!call) throw new Error("user.create was never called");
  return call[0].data as {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    trialEndsAt: Date | null;
    accounts: {
      create: { id: string; accountId: string; providerId: string; password: string };
    };
  };
}

describe("describeUserDeletion", () => {
  it("returns null for an account that does not exist", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    expect(await describeUserDeletion("nope")).toBeNull();
  });

  it("counts what the cascade will take, not what it might", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "customer@example.com",
      name: "Customer",
      plan: "agency",
      isAdmin: false,
      _count: { sessions: 3, upgradeRequests: 1 },
    });
    prismaMock.user.count.mockResolvedValue(2);
    prismaMock.site.count.mockResolvedValue(2);
    prismaMock.crawlRun.count.mockResolvedValue(7);
    prismaMock.strategyReport.count.mockResolvedValue(4);
    prismaMock.propertyAccess.count.mockResolvedValue(2);

    const inv = await describeUserDeletion("u1");
    expect(inv).toMatchObject({
      sites: 2,
      crawlRuns: 7,
      strategyReports: 4,
      gscConnections: 2,
      sessions: 3,
      pendingRequests: 1,
    });
  });

  it("calls the last admin only when nobody else can grant the role", async () => {
    stubInventory({ isAdmin: true, adminTotal: 1 });
    expect((await describeUserDeletion("u1"))?.isLastAdmin).toBe(true);

    stubInventory({ isAdmin: true, adminTotal: 2 });
    expect((await describeUserDeletion("u1"))?.isLastAdmin).toBe(false);

    // A customer who is not an admin is never "the last admin", however few
    // accounts exist in total.
    stubInventory({ isAdmin: false, adminTotal: 1 });
    expect((await describeUserDeletion("u1"))?.isLastAdmin).toBe(false);
  });

  it("counts the env superadmin as an admin for the last-admin test", async () => {
    // The regression this pins: the superadmin holds no `isAdmin` flag, so a
    // count based on the column alone reports zero admins while the only admin
    // account is looking at the screen.
    stubInventory({ email: "techiacourses@gmail.com", isAdmin: false, adminTotal: 1 });
    const inv = await describeUserDeletion("u1");
    expect(inv?.isSuperadmin).toBe(true);
    expect(inv?.isLastAdmin).toBe(true);
  });
});

describe("deleteUser", () => {
  it("refuses the superadmin named by the environment", async () => {
    stubInventory({ email: "techiacourses@gmail.com" });

    const result = await deleteUser({
      userId: "u1",
      confirmEmail: "techiacourses@gmail.com",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.status).toBe(409);
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
  });

  it("refuses to delete yourself", async () => {
    stubInventory({ email: "me@example.com" });

    const result = await deleteUser({
      userId: "u1",
      confirmEmail: "me@example.com",
      actorEmail: "ME@example.com",
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/signed in as/i);
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
  });

  it("refuses the last admin", async () => {
    stubInventory({ isAdmin: true, adminTotal: 1 });

    const result = await deleteUser({
      userId: "u1",
      confirmEmail: "customer@example.com",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/last admin/i);
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
  });

  it("requires the exact address, not a prefix or a substring", async () => {
    stubInventory();

    for (const typed of [
      "customer",
      "customer@example",
      "xcustomer@example.com",
      "customer@example.com.uk",
      "",
    ]) {
      const result = await deleteUser({
        userId: "u1",
        confirmEmail: typed,
        actorEmail: "techiacourses@gmail.com",
      });
      expect(result.ok, `typed: ${JSON.stringify(typed)}`).toBe(false);
      expect(result.ok === false && result.status).toBe(400);
    }
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
  });

  it("accepts the exact address regardless of case and surrounding space", async () => {
    stubInventory();
    prismaMock.user.delete.mockResolvedValue({});

    const result = await deleteUser({
      userId: "u1",
      confirmEmail: "  Customer@Example.COM  ",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(true);
    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
  });

  it("returns the inventory on a refusal, because that is what was being asked", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "customer@example.com",
      name: "Customer",
      plan: "trial",
      isAdmin: false,
      _count: { sessions: 2, upgradeRequests: 0 },
    });
    prismaMock.user.count.mockResolvedValue(2);
    prismaMock.site.count.mockResolvedValue(3);
    prismaMock.crawlRun.count.mockResolvedValue(9);
    prismaMock.strategyReport.count.mockResolvedValue(1);
    prismaMock.propertyAccess.count.mockResolvedValue(0);

    const result = await deleteUser({
      userId: "u1",
      confirmEmail: "wrong@example.com",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.inventory).toMatchObject({ sites: 3, crawlRuns: 9 });
  });

  it("404s an account that is not there rather than reporting a refusal", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const result = await deleteUser({
      userId: "nope",
      confirmEmail: "x@y.com",
      actorEmail: "techiacourses@gmail.com",
    });
    expect(result.ok === false && result.status).toBe(404);
  });
});

describe("createUser", () => {
  it("refuses an address that already has an account", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "u1", email: "taken@example.com" });

    const result = await createUser({
      email: "Taken@Example.com",
      name: "Taken",
      plan: "trial",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.status).toBe(409);
    // The message points at the fix rather than just refusing.
    expect(result.ok === false && result.error).toMatch(/move their plan/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("writes an account that Better Auth can actually sign in with", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation((args) => args.data);

    const result = await createUser({
      email: "  New@Example.COM ",
      name: "  New Person  ",
      plan: "personal",
      actorEmail: "techiacourses@gmail.com",
    });

    expect(result.ok).toBe(true);
    const created = createdData();

    // Normalised, because the unique index on email is case-sensitive and two
    // rows differing only in case would be two accounts with one login.
    expect(created.email).toBe("new@example.com");
    expect(created.name).toBe("New Person");
    // Ids must match what the sign-in route looks up: `accountId` is the user's
    // own id, and both are Better Auth's 32-character alphabet.
    expect(created.id).toHaveLength(32);
    expect(created.accounts.create.accountId).toBe(created.id);
    expect(created.accounts.create.providerId).toBe("credential");
    expect(created.accounts.create.id).toHaveLength(32);
    // Never plaintext. A scrypt envelope is salt:hash, not the password.
    expect(result.ok && result.password).toHaveLength(20);
    expect(created.accounts.create.password).not.toBe(result.ok && result.password);
    expect(created.accounts.create.password).toMatch(/^[0-9a-f]{32}:/);
    // A trial gets a real end date; a paid plan gets none.
    expect(created.trialEndsAt).toBeNull();
  });

  it("stamps a trial end date when provisioning a trial", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation((args) => args.data);

    await createUser({
      email: "trial@example.com",
      name: "",
      plan: "trial",
      actorEmail: "techiacourses@gmail.com",
    });

    const created = createdData();
    expect(created.trialEndsAt).toBeInstanceOf(Date);
    const days = Math.round(
      ((created.trialEndsAt?.getTime() ?? 0) - Date.now()) / (24 * 60 * 60 * 1000),
    );
    expect(days).toBe(14);
    // Falls back to the full address, never an empty row and never the local
    // part — "trial" would read as somebody's actual name.
    expect(created.name).toBe("trial@example.com");
  });

  it("does not claim the address is verified", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation((args) => args.data);

    await createUser({
      email: "unverified@example.com",
      name: "Unverified",
      plan: "trial",
      actorEmail: "techiacourses@gmail.com",
    });

    // Nothing has proved this account controls the address. Marking it verified
    // would leave a password reset as the only remaining proof.
    expect(createdData().emailVerified).toBe(false);
  });
});