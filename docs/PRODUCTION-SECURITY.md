# Production security: what to configure outside the code

Application code stops at the process boundary. Everything below lives in
Vercel (dashboard, Firewall) or GitHub (Actions secrets) and has to be set
by a human with access. Each item says what, where, why, and how to verify.

Status as of the hardening pass: application controls are implemented and
tested (see the implementation report); the items below are the remaining
platform layer.

## 1. Vercel Firewall rules (WAF)

Where: Vercel dashboard → project → Firewall → Custom Rules.
Why: application rate limits stop expensive single-actor abuse; they do not
absorb a flood. These rules shed volumetric and bot traffic before it reaches
a serverless function.

Recommended rules, in order:

1. **Block obvious automation on the funnel.**
   - If request path starts with `/api/leads` AND `User-Agent` matches
     `curl|python-requests|Go-http|Wget|Scrapy|HeadlessChrome` (your judgment
     on headless — agencies do run headless checks, so monitor first).
   - Action: challenge (managed challenge, not block) so a false positive
     costs a checkbox, not a lost customer.
2. **Throttle the expensive endpoints per IP.**
   - Paths: `/api/leads`, `/api/audits`, `/api/strategy`,
     `/api/gsc/sync`, `/api/sites/*/competitors`, `/api/auth/*`.
   - Start permissive (e.g. 60 requests/minute/IP), tighten on evidence.
   - The app returns 429 with `Retry-After`; the Firewall should too.
3. **Throttle the admin API separately, and tightly.**
   - Paths: `/api/admin/*`. Expect a handful of requests per session, so 10
     requests/minute/IP is generous rather than tight.
   - These are already authenticated and every refusal is logged as
     `auth_denied` with the caller's address. This rule exists so a hijacked
     admin session cannot use them to enumerate or spam — not to protect the
     routes themselves, which the app already refuses.
   - Alert on: any `auth_denied` where `surface: "admin"` and the address is
     not one of your own. That event is the only place a probe shows up.
4. **Geo policy (optional).** If the customer base is UK/EU agencies, consider
   challenging unexpected regions on `/api/*` only — never on marketing
   pages, which must stay globally reachable.
5. **Bot Management.** Enable Vercel Bot Management in monitor mode first;
   the free scan is the canary — a spike of `/api/leads` POSTs from data
   centers is scan spam, not users.

How to verify: Firewall → Monitoring shows rule hits. Correlate with the
application's `rate_limited` security events (stdout JSON) — edge blocks
should dominate; app-level 429s should be rare.

## 2. Preview deployment protection

Where: Vercel dashboard → project → Settings → Deployment Protection.
Why: preview builds contain the full app against the production database
connection string shape. Keep Vercel Authentication (SSO) ON for previews
so branch builds are not public.

How to verify: open any `*.vercel.app` preview URL signed out; it must
challenge, not render.

## 3. Environment variables and secrets

Where: Vercel dashboard → project → Settings → Environment Variables.
Why: the app fails closed without secrets, but a missing one in production
is an outage, and a leaked one is an incident.

- `BETTER_AUTH_SECRET`, `GSC_TOKEN_SECRET`: production only, 32+ random
  bytes each, never shared between environments, never in GitHub Actions.
- `DATABASE_URL`: production value only in the Production environment, never
  Preview.
- `RESEND_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`: production values in Production only.
- `NEXT_PUBLIC_SITE_URL`: the canonical domain. Only `NEXT_PUBLIC_*` var
  in the project; audit any addition (client bundle = public).
- `SUPERADMIN_EMAIL`: the one account allowed to grant and revoke the admin
  role (see README Part 10). Must be an address that has actually signed up —
  the role is granted on read, so an address with no `User` row has no login to
  be granted to. Losing this does not lock you out (`npm run admin:set` still
  works, and `isAdmin` rows still work) but it does mean nobody can create the
  next admin from the app.
- `RESEND_API_KEY` + `EMAIL_FROM`: transactional email. `EMAIL_FROM`'s domain
  must be **verified in Resend** as well as set — verification is DNS and cannot
  be checked from the application. Until both halves are done, password reset
  generates a link and then fails to deliver, and no customer is told. Check
  `/admin/email` rather than assuming: it distinguishes a missing key, a missing
  sender, Resend's shared onboarding domain (which only reaches the API key's
  owner), and an unverified domain.
- `EMAIL_SELF_TEST_TO`: one address you control, for proving the chain works
  while `EMAIL_FROM` is still on Resend's onboarding domain. Remove it once a
  real domain is verified.
- GitHub Actions secrets needed: `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
  `VERCEL_PROJECT_ID` (deploy), `DATABASE_URL` (migrate + backup only).

Rotation plan: generate → set in Vercel → redeploy → revoke old. Rotating
`BETTER_AUTH_SECRET` signs everyone out (sessions derive from it): announce
it. Rotating `GSC_TOKEN_SECRET` invalidates every stored refresh token
(decryption fails closed to "reconnect"): announce it louder.

How to verify: `vercel env ls`; no secret values in build logs (the verify
job builds with placeholders by design).

## 4. Security headers

Where: code (`src/middleware.ts`) + verify in production.
Why: headers are the cheapest layer and the easiest to regress.

Verify live (replace with the real domain):

```bash
curl -sI https://oc-seo.vercel.app/ | grep -iE "strict-transport|x-content-type|x-frame|referrer|permissions-policy|cross-origin|content-security"
curl -sI -X POST https://oc-seo.vercel.app/api/leads | grep -i "cache-control"
```

Expected: HSTS `max-age=31536000; includeSubDomains`, `nosniff`,
`strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, restrictive
`Permissions-Policy`, COOP `same-origin-allow-popups`,
`Content-Security-Policy-Report-Only` (report-only today — promote to
enforced `Content-Security-Policy` only after a clean reporting period with
zero console violations), and `Cache-Control: private, no-store` on APIs.

## 5. Cron

There is no HTTP cron surface: the nightly sync is GitHub Actions
(`.github/workflows/sync.yml`) running a server script with `DATABASE_URL`.
No `CRON_SECRET` is needed because there is no URL to call. If an HTTP cron
is ever added, it must require a strong bearer secret validated
constant-time — obscurity is not authentication.

## 6. Database and backups

- The deploy workflow backs up (`pg_dump`) before every migration and
  verifies schema match after. Do not run `prisma migrate` by hand against
  production; let the pipeline do it in order (deploy first, migrate second).
- `RateLimit` rows are abuse counters with hashed email scopes — no PII.
  They reap opportunistically; no maintenance needed.

## 7. What the app already enforces (so dashboard settings stay aligned)

- Auth endpoints: Better Auth rate limits on a shared Postgres backend
  (10 sign-ins/15min, 10 signups/hour, 5 resets/hour per IP).
- Expensive routes: per-user/per-IP fixed windows in code (scan, audit,
  strategy, sync, competitors, claim).
- OAuth: read-only Search Console scopes, single-use state, encrypted
  refresh tokens (AES-256-GCM), local-only disconnect.
- Crawler: pinned-IP egress, 5-hop validated redirects, 8–10MB body caps,
  same-site + robots enforcement, serial polite fetching.
- Plans: server-side quotas on sites, crawl pages, syncs/day, AI/month,
  plus trial expiry — the pricing page promises refusals, the code delivers
  them with `upgrade: true` for the upsell. The plan column is a database enum,
  so an unpriced plan cannot be stored.
- Admin surface: `/admin/**` pages redirect non-admins; the admin APIs return 403
  JSON (never a redirect, which `fetch` would follow to a 200 HTML page and read
  as success) and log every refusal with the route and the caller's address.
  Role changes are superadmin-only and audited as `admin_role_changed`. Account
  creation and deletion are superadmin-only and audited as
  `admin_user_created` / `admin_user_deleted` with the actor and the number of
  sites and crawls destroyed.
- Email: every outbound message is recorded in `EmailDelivery` before the
  provider is called, so "did this customer get their reset link" has an answer
  in the product rather than only in stdout. `/api/admin/email` is admin-readable;
  `/api/admin/email/send` is superadmin-only and rate limited, because a message
  that reaches a stranger is not a read-only act.
- The onboarding domain is refused for customer-facing mail at the only function
  all senders pass through. `kind: "test"` may use it, and then only to the
  single address in `EMAIL_SELF_TEST_TO`. So no customer's password reset is
  ever attempted through a domain that cannot reach them.
- Provider failure reasons are never returned to the public. `/api/leads` sends
  a boolean and one safe sentence; the reason stays in the admin console and the
  log.
- Superadmin password: never in the environment. `npm run admin:bootstrap`
  writes it through Better Auth's own hasher. If a `SUPERADMIN_PASSWORD` ever
  appears in a Vercel env var, delete it — the app does not read it, but a
  standing superadmin credential in the project settings is exactly the thing
  the command exists to avoid.
