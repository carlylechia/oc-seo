import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccountSummary, requireSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { SignOutButton } from "@/components/sign-out-button";

/**
 * Profile.
 *
 * The one place the account's email address appears. Everywhere else — the
 * sidebar, the top bar, screenshots of either — shows the name, because an
 * address in persistent chrome is readable over a shoulder and in every
 * screenshot, while a name is not a login identifier.
 *
 * The second half of the page answers "what does this tool hold of mine":
 * every Google account reaching this account's sites, and which site each
 * property is linked to. That inventory matters precisely because the tokens
 * are invisible everywhere else.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profile",
  robots: { index: false, follow: false },
};

interface Connection {
  accountEmail: string;
  connectedAt: Date;
  lastUsedAt: Date | null;
  lastError: string | null;
  links: { siteId: string; origin: string; propertyUrl: string }[];
}

export default async function ProfilePage() {
  const session = await requireSession();
  const account = await getAccountSummary();
  if (!account) redirect("/signin?next=/profile");

  // Only this account's own sites. An operator's dashboard may list unowned
  // rows, but the profile's connection inventory is about what reaches *your*
  // data — someone else's property link is not yours to see here.
  const accesses = await prisma.propertyAccess.findMany({
    where: { site: { ownerId: session.user.id } },
    include: {
      account: {
        select: {
          email: true,
          connectedAt: true,
          lastUsedAt: true,
          lastError: true,
        },
      },
      site: { select: { id: true, origin: true } },
    },
    orderBy: { grantedAt: "desc" },
  });

  const connections = new Map<string, Connection>();
  for (const access of accesses) {
    const existing = connections.get(access.account.email);
    const link = {
      siteId: access.site.id,
      origin: access.site.origin,
      propertyUrl: access.propertyUrl,
    };
    if (existing) {
      existing.links.push(link);
    } else {
      connections.set(access.account.email, {
        accountEmail: access.account.email,
        connectedAt: access.account.connectedAt,
        lastUsedAt: access.account.lastUsedAt,
        lastError: access.account.lastError,
        links: [link],
      });
    }
  }

  const trial = account.trial;
  const expiryLine =
    trial.state === "active"
      ? `Trial ends in ${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"} — ${trial.expiry?.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
      : trial.state === "ends-today"
        ? "Trial ends today"
        : trial.state === "expired"
          ? `Trial ended ${trial.expiry?.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
          : `${account.plan.price} ${account.plan.pricePer}`;

  const showUpgrade = account.planId !== "agency";

  return (
    <>
      <div className="page-head">
        <p className="section-label">Account</p>
        <h2>{account.name}</h2>
        <p className="muted small">{account.email}</p>
      </div>

      <div className="card">
        <h3 className="section-title">Plan</h3>
        <div className="profile-plan-row">
          <span className="plan-chip">{account.plan.name}</span>
          <span className="muted small">{expiryLine}</span>
        </div>
        <p className="muted small">{account.plan.summary}</p>
        {showUpgrade ? (
          <p>
            <Link
              href="/pricing"
              className="button"
            >
              {trial.state === "expired" ? "Choose a plan" : "Upgrade"}
            </Link>
          </p>
        ) : (
          <p className="muted small">
            You are on the top tier. To change anything, contact us — plan
            changes are applied by the operator for now.
          </p>
        )}
      </div>

      <div className="card">
        <h3 className="section-title">Connected Search Console accounts</h3>
        {connections.size === 0 ? (
          <div>
            <p className="muted">
              No Google accounts connected yet. Connect one from any of your
              sites to pull real performance data.
            </p>
            <p>
              <Link href="/app" className="button button-ghost">
                Go to your sites
              </Link>
            </p>
          </div>
        ) : (
          <div className="profile-connections">
            {[...connections.values()].map((connection) => (
              <article key={connection.accountEmail} className="profile-connection">
                <header className="profile-connection-head">
                  <div>
                    <p className="profile-connection-email">
                      {connection.accountEmail}
                    </p>
                    <p className="muted small">
                      Connected{" "}
                      {connection.connectedAt.toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      {connection.lastUsedAt
                        ? ` · last used ${connection.lastUsedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
                        : ""}
                    </p>
                  </div>
                  {connection.lastError ? (
                    <span className="badge badge-warn">attention needed</span>
                  ) : (
                    <span className="badge badge-good">healthy</span>
                  )}
                </header>
                <ul className="profile-connection-links">
                  {connection.links.map((link) => (
                    <li key={`${link.siteId}-${link.propertyUrl}`}>
                      <Link href={`/sites/${link.siteId}`} className="site-link">
                        {link.origin}
                      </Link>
                      <span className="mono small muted">
                        {" "}
                        · {link.propertyUrl}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="section-title">Sign out</h3>
        <p className="muted small">
          Ends this session on this device. Other signed-in devices stay signed
          in.
        </p>
        <SignOutButton />
      </div>
    </>
  );
}
