import { NextResponse } from "next/server";
import { z } from "zod";
import { superadminApiUser } from "@/lib/auth/admin-guard";
import { deleteUser } from "@/lib/admin/accounts";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Delete an account and everything it owns, irreversibly.
 *
 * Superadmin only, and the domain guards live in
 * `src/lib/admin/accounts.ts` — the three refusals that make lockout
 * impossible (never the superadmin, never yourself, never the last admin) plus
 * the exact-address confirmation.
 *
 * ## Why this is POST rather than DELETE
 *
 * Because it needs a body. `fetch` cannot send one with DELETE without
 * complaint, and a query string carrying `confirmEmail` would put the typed
 * confirmation into access logs and `Referer` headers. A POST to a
 * `…/delete` path says what it is and keeps the confirmation out of the URL.
 *
 * ## The inventory in the response
 *
 * A refusal returns the inventory alongside the error. That is deliberate: the
 * operator was told they could not delete this account, and the useful next
 * thing is what the account holds — the question they were asking in the first
 * place.
 */
const BodySchema = z.object({
  userId: z.string().min(1),
  confirmEmail: z.string().min(1).max(320),
});

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await superadminApiUser("admin/users/delete");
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
      { error: "userId and the account's exact address are both required." },
      { status: 400 },
    );
  }

  try {
    const result = await deleteUser({
      userId: parsed.data.userId,
      confirmEmail: parsed.data.confirmEmail,
      actorEmail: auth.user.email,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, inventory: result.inventory ?? null },
        { status: result.status },
      );
    }

    return NextResponse.json({ ok: true, inventory: result.inventory });
  } catch (error) {
    console.error("Admin user delete failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not delete that account") },
      { status: 500 },
    );
  }
}