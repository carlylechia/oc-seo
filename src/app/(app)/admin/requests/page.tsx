import type { Metadata } from "next";
import { requireAdminUser } from "@/lib/auth/admin-guard";
import { prisma } from "@/lib/db";
import { getPlan } from "@/lib/pricing";
import { RequestRow } from "./request-row";

/**
 * Every outstanding upgrade request, oldest last so the queue reads like an
 * inbox.
 *
 * One row per ask: who, which tier, what they said. Approve moves the account to
 * the requested tier and closes the row in the same transaction, so a half-applied
 * approval is not representable. Reject closes the row and leaves the account
 * exactly where it was.
 *
 * The plan label is resolved through `getPlan` rather than printed from the raw
 * enum value, so a request for a tier that has since been withdrawn from
 * `PLANS` reads as withdrawn instead of as a mystery word.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Upgrade requests",
  robots: { index: false, follow: false },
};

const MAX_ROWS = 200;

export default async function AdminRequestsPage() {
  await requireAdminUser();

  const requests = await prisma.upgradeRequest.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true, email: true, plan: true } } },
    take: MAX_ROWS,
  });

  const approvedThisMonth = await prisma.upgradeRequest.count({
    where: { status: "approved", processedAt: { gte: startOfMonth() } },
  });

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Admin · requests</p>
        <h2>Upgrade requests</h2>
        <p className="muted small">
          Requests a customer has sent from their own profile, oldest first.
          Approving moves their plan to the tier they asked for and closes the
          request. Rejecting only closes the request — it never changes an
          account.
        </p>
      </div>

      <div className="admin-summary">
        <span className="badge badge-warn">{requests.length} waiting</span>
        <span className="badge badge-muted">{approvedThisMonth} approved this month</span>
      </div>

      {requests.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Nothing waiting. When someone asks for a plan from their profile, it
            appears here and the operator is emailed.
          </p>
        </div>
      ) : (
        <div className="findings">
          {requests.map((request) => (
            <RequestRow
              key={request.id}
              id={request.id}
              name={request.user?.name ?? ""}
              email={request.email}
              planName={planName(request.plan)}
              note={request.note}
              createdAt={request.createdAt.toISOString()}
              currentPlanName={planName(request.user?.plan ?? "")}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The tier's name as the pricing page writes it.
 *
 * A `UpgradeRequest` row can outlive a tier being withdrawn from `PLANS` — the
 * enum value stays valid, the catalogue entry does not. Falling back to the
 * stored value shows the operator what was actually requested, which is what
 * they need to decide, rather than a blank or a crash.
 */
function planName(plan: string): string {
  try {
    return getPlan(plan as never).name;
  } catch {
    return plan;
  }
}

function startOfMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}
