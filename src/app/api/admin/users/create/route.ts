import { NextResponse } from "next/server";
import { z } from "zod";
import { superadminApiUser } from "@/lib/auth/admin-guard";
import { PLANS } from "@/lib/pricing";
import { createUser } from "@/lib/admin/accounts";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Create an account.
 *
 * Superadmin only — not merely admin. Creating an account is how you get into
 * the product, so it belongs to the same authority that can grant admin, and to
 * no lower one. The domain rules and every refusal live in
 * `src/lib/admin/accounts.ts`; this route is transport.
 *
 * The response carries a generated password **once**. It is never stored in
 * plaintext and there is no way to read it back, so the UI must present it as
 * final: if the operator loses it, the answer is a reset, not a lookup.
 */
const BodySchema = z.object({
  email: z.string().email().max(320),
  name: z.string().max(120).optional(),
  plan: z.enum(PLANS.map((p) => p.id) as [string, ...string[]]),
});

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await superadminApiUser("admin/users/create");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "A valid email and one of our plans are required." },
      { status: 400 },
    );
  }

  try {
    const result = await createUser({
      email: parsed.data.email,
      name: parsed.data.name ?? "",
      plan: parsed.data.plan as never,
      actorEmail: auth.user.email,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      {
        ok: true,
        user: result.user,
        password: result.password,
        // Stated in the payload as well as the UI, so the warning travels with
        // the value if a future caller reads the response instead of the screen.
        passwordNotice: "Shown once. It is not stored in readable form and cannot be retrieved later.",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Admin user create failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not create that account") },
      { status: 500 },
    );
  }
}