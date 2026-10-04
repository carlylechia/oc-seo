import { NextResponse } from "next/server";
import { z } from "zod";
import { superadminApiUser } from "@/lib/auth/admin-guard";
import { setAdminFlag, isSuperadminEmail } from "@/lib/auth/admin";
import { toSafeErrorMessage } from "@/lib/security/errors";
import { securityEvent } from "@/lib/security/events";

const BodySchema = z.object({
  email: z.string().email(),
  admin: z.boolean(),
});

export const dynamic = "force-dynamic";

/** Create or remove another admin. Superadmin only. */
export async function POST(request: Request) {
  const auth = await superadminApiUser("admin/admins");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "email and admin are required" }, { status: 400 });
  }

  // Re-derived from the authenticated row rather than passed as `true`. A
  // literal would be an assertion about a fact this function cannot check; this
  // is the same rule evaluated a second time against the caller's own address,
  // so the two layers cannot disagree by accident.
  const result = await setAdminFlag({
    email: parsed.data.email,
    admin: parsed.data.admin,
    performedBySuperadmin: isSuperadminEmail(auth.user.email),
  });
  if (!result.updated) {
    return NextResponse.json({ error: result.reason ?? "Could not update" }, { status: 400 });
  }
  securityEvent("admin_role_changed", { email: parsed.data.email, admin: parsed.data.admin }, "warn");
  return NextResponse.json({ ok: true });
}
