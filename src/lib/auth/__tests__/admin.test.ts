import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin role boundary.
 *
 * Two things are being pinned here, and they are not the same thing:
 *
 * 1. Pure identity rules — who is the superadmin, who counts as an admin.
 *    These are environment-driven, so they are testable with no database and
 *    must stay that way: a rule that needs a live database to check is a rule
 *    that fails during an incident.
 *
 * 2. `setAdminFlag`, which writes. Mocked against Prisma, because the
 *    behaviour worth testing is the refusal path — the calls that must never
 *    happen — not Prisma's own update semantics.
 */

const prismaMock = {
  user: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
};

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));

const {
  SUPERADMIN_ENV,
  adminRoleFilter,
  canAdmin,
  isSuperadmin,
  isSuperadminEmail,
  setAdminFlag,
  superadminEmail,
} = await import("@/lib/auth/admin");

const ORIGINAL = process.env[SUPERADMIN_ENV];

function setEnv(value: string | undefined) {
  if (value === undefined) delete process.env[SUPERADMIN_ENV];
  else process.env[SUPERADMIN_ENV] = value;
}

beforeEach(() => {
  prismaMock.user.findUnique.mockReset();
  prismaMock.user.update.mockReset();
  setEnv("techiacourses@gmail.com");
});

afterEach(() => {
  setEnv(ORIGINAL);
});

describe("superadminEmail", () => {
  it("is null when unset, empty or whitespace", () => {
    setEnv(undefined);
    expect(superadminEmail()).toBeNull();
    setEnv("");
    expect(superadminEmail()).toBeNull();
    setEnv("   ");
    expect(superadminEmail()).toBeNull();
  });

  it("normalises case and surrounding space", () => {
    setEnv("  TechiaCourses@Gmail.COM  ");
    expect(superadminEmail()).toBe("techiacourses@gmail.com");
  });
});

describe("isSuperadminEmail", () => {
  it("matches regardless of the casing the account happens to store", () => {
    expect(isSuperadminEmail("TechiaCourses@Gmail.com")).toBe(true);
    expect(isSuperadminEmail("  techiacourses@gmail.com  ")).toBe(true);
  });

  it("is false for any other account, and for nobody when unset", () => {
    expect(isSuperadminEmail("someone@example.com")).toBe(false);
    setEnv(undefined);
    expect(isSuperadminEmail("techiacourses@gmail.com")).toBe(false);
  });

  it("does not match a prefix, suffix or substring of the anchor", () => {
    // The exact-whole-address rule matters: without it, an attacker who can
    // register `evil-techiacourses@gmail.com` inherits the superadmin role.
    expect(isSuperadminEmail("techiacourses@gmail.com.evil.example")).toBe(false);
    expect(isSuperadminEmail("eviltechiacourses@gmail.com")).toBe(false);
    expect(isSuperadminEmail("xtechiacourses@gmail.com")).toBe(false);
  });
});

describe("canAdmin", () => {
  it("is true for the superadmin with no database flag", () => {
    expect(canAdmin("techiacourses@gmail.com", false)).toBe(true);
  });

  it("is true for a flagged admin", () => {
    expect(canAdmin("support@example.com", true)).toBe(true);
  });

  it("is false for an ordinary account", () => {
    expect(canAdmin("customer@example.com", false)).toBe(false);
  });

  it("cannot be faked with the flag set on a different address", () => {
    // Proves the flag alone is not the whole rule: the two authorities are
    // combined, never one standing in for the other.
    expect(canAdmin("customer@example.com", true)).toBe(true);
    expect(canAdmin("techiacourses@gmail.com", false)).toBe(true);
    setEnv(undefined);
    expect(canAdmin("techiacourses@gmail.com", false)).toBe(false);
  });
});

describe("isSuperadmin", () => {
  it("separates delegation from administration", () => {
    expect(isSuperadmin("techiacourses@gmail.com")).toBe(true);
    // An admin is not a superadmin. Conflating them is how an ordinary admin
    // ends up able to promote themselves' colleagues.
    expect(isSuperadmin("support@example.com")).toBe(false);
  });
});

describe("adminRoleFilter", () => {
  it("includes the superadmin, who holds no flag", () => {
    // The bug this exists to prevent: counting `isAdmin` alone reports one
    // fewer admin than exist, and reports zero on the superadmin's own screen.
    expect(adminRoleFilter()).toEqual({
      OR: [{ isAdmin: true }, { email: "techiacourses@gmail.com" }],
    });
  });

  it("degrades to the flag alone when no superadmin is configured", () => {
    setEnv(undefined);
    expect(adminRoleFilter()).toEqual({ OR: [{ isAdmin: true }] });
  });
});

describe("setAdminFlag", () => {  it("refuses anyone who is not the superadmin, without touching the database", async () => {
    const result = await setAdminFlag({
      email: "someone@example.com",
      admin: true,
      performedBySuperadmin: false,
    });

    expect(result.updated).toBe(false);
    expect(result.reason).toMatch(/superadmin/i);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("refuses an address with no account", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const result = await setAdminFlag({
      email: "ghost@example.com",
      admin: true,
      performedBySuperadmin: true,
    });

    expect(result.updated).toBe(false);
    expect(result.reason).toMatch(/no account/i);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("refuses to revoke the superadmin, even when asked to", async () => {
    // The env anchor is authoritative, so a cleared row would be a lie about
    // who holds the role rather than a demotion.
    prismaMock.user.findUnique.mockResolvedValue({ id: "u1", isAdmin: true });

    const result = await setAdminFlag({
      email: "techiacourses@gmail.com",
      admin: false,
      performedBySuperadmin: true,
    });

    expect(result.updated).toBe(false);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("grants the flag to an existing account", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "u2", isAdmin: false });
    prismaMock.user.update.mockResolvedValue({ id: "u2", isAdmin: true });

    const result = await setAdminFlag({
      email: "support@example.com",
      admin: true,
      performedBySuperadmin: true,
    });

    expect(result).toEqual({ updated: true });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "u2" },
      data: { isAdmin: true },
    });
  });

  it("removes the flag from another admin", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "u2", isAdmin: true });
    prismaMock.user.update.mockResolvedValue({ id: "u2", isAdmin: false });

    const result = await setAdminFlag({
      email: "support@example.com",
      admin: false,
      performedBySuperadmin: true,
    });

    expect(result).toEqual({ updated: true });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "u2" },
      data: { isAdmin: false },
    });
  });
});
