# teChia SEO

> Know what to fix first.

Automated technical SEO auditing, plus a strategy engine that ranks what to do
next. Point it at any website; it crawls the pages, checks them against the
on-page and technical factors that affect search visibility, and returns a
prioritised list of what to fix — with the evidence for each finding.

Most SEO tools hand you a list of problems and leave you to work out which ones
matter. This one reads your Search Console alongside the crawl and ranks every
issue by the clicks it should recover, divided by the hours to fix. The first
item on the list is the one to do today.

Brand, palette and voice: see **[BRAND.md](BRAND.md)**.

## What it does and does not do

**Does:** technical and on-page auditing, plus a ranked opportunity analysis
from your own Search Console data. See Part 2 (Search Console integration),
Part 3 (scheduled sync and trend) and Part 4 (the strategy engine) below.

**Does not:** promise rankings. Ranking depends on content quality,
competition and links, none of which we can verify from page source. There is
also no backlink index and no keyword volume data — see
[the honest answers](#the-backlink-question-answered-honestly) below for why.

The tool covers roughly the 80% of SEO that is automatable; the remaining 20% is
where we sell as an agency.

## Stack

Next.js 16 (App Router) · TypeScript · Prisma · PostgreSQL · Zod · Vitest ·
plain CSS.

No Tailwind and no ESLint. Tailwind 4 pulls in `@tailwindcss/oxide` and the
browserslist chain, which timed out repeatedly on this network; hand-written CSS
keeps the dependency tree small and the install reliable.

## Setup

```bash
npm install
cp .env.example .env      # adjust DATABASE_URL if needed
npm run db:push           # create tables
npm run dev
```

Then open http://localhost:3000 — that is the landing page. The app itself is at
**`/app`**.

### Database

Postgres must be running and reachable as the role named in `DATABASE_URL`.
A Homebrew install has no `postgres` superuser — it uses your macOS username:

```
DATABASE_URL="postgresql://<your-username>@127.0.0.1:5432/oc_seo?schema=public"
```

## Routes

| Route | What it is |
| --- | --- |
| `/` | Marketing landing page |
| `/pricing` | Plans, limits and the comparison table |
| `/scan` | Free ten-page audit for an email address. The funnel |
| `/signin`, `/signup` | Self-hosted accounts. Both honour a validated `?next=` |
| `/app` | The dashboard: audit form and your sites |
| `/sites/[id]` | One site: score, opportunities, competitors, Search Console, strategy report |
| `/audits/[id]` | A single crawl's findings |
| `/legal/terms`, `/legal/privacy` | Served as pages, not markdown |
| `/scan/[id]` | Tokenised public report for someone not signed in |
| `/robots.txt`, `/sitemap.xml` | Generated from the public route list |

Internal API routes worth knowing about:

| Route | What it is |
| --- | --- |
| `POST /api/claim` | Attaches scans run before sign-up to the new account. See Part 8 |
| `POST /api/auth/*` | Better Auth. Requires `application/json`; a plain form POST gets a 415 |
| `POST /api/leads` | The free scan. Not rate-limited yet — see Part 8 |

The marketing and app pages live in separate route groups
(`src/app/(marketing)/`, `src/app/(app)/`). Route groups do not affect URLs, so
`/sites/[id]` and `/audits/[id]` kept the addresses they always had when the
dashboard moved from `/` to `/app`.

## Usage

Web UI at `/app`, or straight from the terminal:

```bash
npm run audit:cli -- https://techiadigital.com 25
```

The optional second argument caps how many pages to crawl (default 25).

## Operator commands

The ones you will actually need. Full explanations further down; this is the
lookup table.

| Command | What it does |
| --- | --- |
| `npm run admin:bootstrap` | Set or **rotate the superadmin's password** |
| `npm run admin:bootstrap -- --email you@example.com` | Set or rotate **any** account's password, keeping all its data |
| `npm run admin:set -- you@example.com on\|off` | Grant or revoke the admin role |
| `npm run plans:set -- you@example.com personal` | Move a customer's plan |
| `npm run db:studio` | Browse and edit any table by hand |
| `npm run admin:db` | **Point the scripts at production** (see below) |

### Rotating a password

```bash
# The superadmin — who it is comes from SUPERADMIN_EMAIL
npm run admin:bootstrap

# Any other account. Sites, crawls and reports are untouched: this writes one
# column on one row. It is NOT a user delete.
npm run admin:bootstrap -- --email chiacarlyle@gmail.com
```

You are prompted for the new password, **invisibly**. If you are scripting it:

```bash
printf 'YourNewPassword!2026\n' | npm run admin:bootstrap -- --stdin
npm run admin:bootstrap -- --stdin -- --email someone@example.com
```

Minimum 12 characters. For a strong random one:

```bash
node -e "console.log(require('better-auth/crypto').generateRandomString(22))"
```

**Rotating in production.** Same command, different database. Never type the
production password into Vercel — you type it into your terminal once:

```bash
npm run admin:db -- admin:bootstrap -- --stdin --email techiacourses@gmail.com
```

`admin:db` is a wrapper that points `DATABASE_URL` at production for one command
and refuses to run if you have not confirmed the target. See
[Running a command against production](#running-a-command-against-production).

**If the account does not exist yet**, add `--create` to provision it:

```bash
npm run admin:bootstrap -- --create        # uses SUPERADMIN_EMAIL
npm run admin:bootstrap -- --create --email new@example.com
```

**Why there is no `SUPERADMIN_PASSWORD` in the environment.** The password is
hashed with scrypt and stored only in `Account.password`. There is no plaintext
anywhere — not in `.env`, not in a log, not in the database — so there is nothing
to put in an env var in the first place. It also means the app never *reads* a
superadmin password, so an env leak cannot yield one. Setting one would be worse:
whoever can edit the environment could then silently reset it.

Run it again to rotate. No redeploy.

### Granting and revoking admin

```bash
npm run admin:set -- colleague@example.com on
npm run admin:set -- colleague@example.com off
```

Or use `/admin/admins` in the app — that is the normal way. The script exists for
bootstrapping the first admin and for removing yourself.

### Running a command against production

Every command above reads `DATABASE_URL`, which means the same command runs
against your laptop in development and production in a deployed shell. Getting
that wrong is not a small mistake — `plans:set` against the wrong database looks
like it worked.

So the production target is named separately, and confirmed out loud:

```bash
export PROD_DATABASE_URL="postgresql://…"   # shell only — never in .env
npm run admin:db -- admin:bootstrap -- --stdin --email you@example.com
```

The value is in Vercel → Settings → Environment Variables → `DATABASE_URL`
(Production).

**What it does:**

- Prints the target host and waits for you to type it back. Nothing runs until
  you do.
- Warns if the host is not one it recognises as a hosted database.
- Overrides `DATABASE_URL` **for that child process only**. Your shell is
  untouched afterwards, so the next command is back on your local database. The
  safe direction to get wrong.
- Refuses `migrate`, `db:push` and `db:studio`, with the reason. Migrations are
  the deploy workflow's job, in order, after a backup; running one by hand skips
  both the backup and the ordering, which is how the October incident happened.
- Reads `PROD_DATABASE_URL` from the process environment, never from `.env`, so a
  development file cannot quietly supply a production URL.

In a non-interactive context (CI, a pipe) there is no prompt, so it requires
`CONFIRM_PROD=1` rather than assuming yes.

### Which database am I talking to?

Two variables decide it, and they must agree:

| Variable | Used for |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Canonical URLs, and **the links inside every email** |
| `BETTER_AUTH_URL` | Cookie origin and Better Auth's own redirects |

On localhost, set both to `http://localhost:3000`. If `NEXT_PUBLIC_SITE_URL` is
unset it falls back to `https://oc-seo.vercel.app`, so a password reset you
trigger locally will email you a link to **production** — a different database,
with different accounts. That is a known gap, tracked below.

## How it works

| File | Responsibility |
| --- | --- |
| `src/lib/audit/url.ts` | URL normalisation, robots-aware path filtering, archive detection |
| `src/lib/audit/extract.ts` | HTML → `PageFacts`. Pure, no I/O |
| `src/lib/audit/rules.ts` | The checks. Each is a pure function returning findings |
| `src/lib/audit/scoring.ts` | Findings → 0-100 score |
| `src/lib/audit/crawler.ts` | Network I/O, queue, robots.txt, sitemaps |
| `src/lib/audit/service.ts` | Persists a crawl as an immutable snapshot |
| `src/lib/audit/input.ts` | Zod validation + SSRF guards |
| `src/lib/brand.ts` | Name, tagline, URLs, nav. Single source of truth |
| `src/lib/pricing.ts` | Plans, limits, and the checks that enforce them |

Two design decisions worth knowing before changing things:

**Rules are pure.** Every rule takes `(PageFacts, SiteContext)` and returns
findings. Nothing fetches, nothing writes. That is why the test suite can cover
them without a network or a database.

**Site-wide rules are separate.** `robots.txt` and sitemap checks run once per
crawl via `auditSite`, not once per page. Otherwise a site with no sitemap
reports it once per page and the score becomes meaningless.

## Scoring

Each distinct rule is penalised by its most severe instance, scaled by
`sqrt(count)` — a rule firing on 50 pages should not be 50x worse than one
firing on a single page. The penalty budget grows with `log2(pageCount)` so a
larger site is not mechanically punished for having more surface area.

Thresholds live in `THRESHOLDS` in `rules.ts`.

## Tuning notes

Archive pages (author, category, tag) are deliberately **not** flagged as thin
content. They are lists of links and are short by design; flagging them buries
real findings under noise. Because a slug list cannot cover every language, the
rule also falls back to a structural signal: low word count plus many distinct
internal outbound links.

## Deployment

The app is a standard Next.js project and deploys to Vercel as-is.

### Prerequisites

```bash
npm install    # postinstall runs `prisma generate`
```

That `postinstall` matters: without it the Prisma client is not generated on a
fresh machine and the build fails with an unresolved import.

### Environment variables

Set these in the host's dashboard, never in a committed file:

```
DATABASE_URL             postgresql://...?sslmode=require
NEXT_PUBLIC_SITE_URL     https://your-domain   (canonical, robots, sitemap)
ENABLE_KEYWORD_AUTOCOMPLETE  true  (optional — tier 3, see Part 6)
OPENAI_API_KEY           (optional — enables the written plan)
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REDIRECT_URI      https://<your-domain>/api/gsc/callback
GSC_TOKEN_SECRET         openssl rand -base64 32
```

`GSC_TOKEN_SECRET` encrypts stored OAuth refresh tokens. **The same value must be
used in every environment** — local, preview and production — or a token written
in one cannot be read in another. Changing it invalidates every existing
connection.

`ENABLE_KEYWORD_AUTOCOMPLETE=true` enables tier 3 keyword expansion. It is off
by default because it queries a Google endpoint whose ToS prohibits automation.
Read the reasoning in Part 6 before turning it on.

`NEXT_PUBLIC_SITE_URL` is `NEXT_PUBLIC`-prefixed because it is read in client
components. Without it, `metadataBase`, canonical URLs, `robots.txt` and
`sitemap.xml` all fall back to the deployment slug, which is a Vercel project
identifier rather than the real address.

> `.env.local` overrides `.env` in Next.js's load order. Editing `.env` alone has
> no effect if `.env.local` exists.

### Database

Use the provider's **pooled** connection string for `DATABASE_URL`. Serverless
functions open a connection per invocation, and an unpooled string will exhaust
the connection limit on a free tier. Providers usually expose the direct string
separately for migrations.

Prisma Postgres works with no code changes: it hands back a standard
`postgres://…?sslmode=require` URL, not the older `prisma+postgres://` scheme
that needs a special driver.

Apply migrations to production from a machine you control:

```bash
DATABASE_URL="<production url>" npx prisma migrate deploy
```

Do not run migrations inside the build step. A build should be reproducible and
side-effect free; a schema change should be an explicit, reviewable act.

### A migration must be tested against an empty database

`0_init` plus any hand-written migration is the whole schema. A migration that
only ever ran against a developer database built with `prisma db push` has never
been executed at all, and it will contain references to tables and columns that
do not exist on a clean instance.

This is not hypothetical: `1_google_accounts` shipped with three such faults and
failed on its first production run. It is now guarded to run on both an existing
database and an empty one. `2_page_topics` adds `IF NOT EXISTS` for the same
reason.

The local dev database had never had migrations applied to it — it was built with
`db push` — which is exactly how the `1_google_accounts` faults survived review.
It has been baselined with `migrate resolve --applied` so migrations are the
source of truth locally too. Check any environment with:

```bash
npx prisma migrate diff --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma --exit-code   # expects: no difference
```

### Deploying on merge

`.github/workflows/deploy.yml` runs when `main` moves: **verify → deploy →
migrate**, in that order.

**Why CI deploys instead of Vercel.** The Vercel project was created from the
command line, so Vercel marks it `"sourceless": true`. A git repository *is*
attached, so pushing a branch produces a preview deployment and PR comments — but
`sourceless` means the production branch is not watched, and **merging to `main`
deploys nothing**. It fails silently.

Verified rather than assumed: `vercel git connect` reports the repository "is
already connected" and refuses to change anything, `PATCH /v9/projects/{id}`
rejects `link` outright, and both production deployments in the project's history
carry `gitEvent: None`, i.e. they were CLI deploys. The only in-dashboard fix is
creating a fresh git-connected project, which means re-attaching the domain and
every environment variable. Deploying from CI is deterministic and does not
depend on Vercel's project model at all.

Needs `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` as repository
secrets, and `PRODUCTION_URL` as a variable. The CLI links from those env vars, so
no `.vercel` directory has to be committed.

#### Why deploy happens *before* migrate

This ordering is the substance of the file, and it is the opposite of what happens
by accident.

| Code | Schema | Outcome |
| --- | --- | --- |
| new | old | **Degraded but working.** New code only uses `findFirst`, valid against both schemas. Cost is a lost uniqueness guarantee for seconds. |
| old | new | **Broken.** Migration 6 dropped `Site_origin_key`; the old code called `upsert({ where: { origin } })`, which needs it. Confirmed locally to fail. |

New code on an old schema is safe; old code on a new schema is not. So deploy
first and migrate second, and the window is the safe direction.

This was not theoretical. An earlier merge ran the old `migrate.yml` on push to
`main`, applied migration 6, and then had **no deploy at all** — leaving
production on old code against a new schema until someone noticed and deployed by
hand.

#### The three jobs

- **`verify`** gates everything: typecheck, unit tests, production build. A broken
  commit never reaches production.
- **`deploy`** runs `vercel deploy --prod`, then **confirms production actually
  serves** with a retried `curl`. A green deploy that never took effect must not
  read as a green pipeline.
- **`migrate`** needs `deploy`, so the schema is never ahead of the code. Only
  `DATABASE_URL` is needed.

Migrations stay out of `npm run build`, deliberately. Vercel can run several
builds concurrently for a branch — preview deploys, retried builds — and two
simultaneous `migrate deploy` calls on one database can deadlock or partially
apply a migration. A build should be reproducible and side-effect free; a schema
change should be an explicit, reviewable act.

The migrate job:

- **Queues rather than cancels** on a second run (`cancel-in-progress: false`).
  Cancelling a migration mid-flight leaves a schema change half-applied, which is
  worse than waiting.
- **Takes a `pg_dump` backup first** and uploads it as an artifact, so a bad
  migration is a rollback rather than an incident. Refuses to migrate if the dump
  comes out empty.
- **Verifies after applying**, failing if production does not match
  `schema.prisma`. That catches "edited the schema, merged without writing a
  migration" — where the migrations apply cleanly and the app then breaks at the
  first query touching a new column.

Two details worth keeping: `pg_dump` rejects Prisma's `?schema=` parameter
outright, so the workflow strips it before dumping (production's URL happens not
to include it; a local or preview one does). And GitHub's runner ships
PostgreSQL client 16 while production is on 17, so the job installs
`postgresql-client-17` and names the binary explicitly — installing 17 leaves 16
first on `PATH`.

#### Why the `verify` build uses placeholder secrets

`next build` evaluates route modules to collect their config. The auth stack
used to throw at module scope when `NODE_ENV=production` and
`BETTER_AUTH_SECRET` was missing, which failed builds with
`Failed to collect page data for /api/auth/[...all]` — and was also the cause
of the long-broken Vercel previews.

That guard has since moved to fire on use rather than on import
(`getAuth()` in `lib/auth/server.ts` builds the instance lazily, and the auth
route is `force-dynamic` so the build never executes it). A build therefore
needs no secrets at all — verified by building with every secret stripped —
and a running application without a secret still refuses to serve auth, which
is pinned by `src/lib/auth/__tests__/server-lazy.test.ts`.

The `verify` job still supplies **placeholders**, not real secrets, as
defence in depth: none of the values are used at build time — `DATABASE_URL`
merely has to parse, because Prisma connects lazily (verified by building
successfully against a port with nothing listening on it). So the production
session-signing key never needs to live in GitHub Actions, which is strictly
better than adding it as a secret just to make a build pass.

### Scheduled sync

`.github/workflows/sync.yml` runs `npm run sync:all` nightly at 03:17 UTC. Two
deliberate choices: not on the hour (every scheduled workflow in the world fires
at `:00` and the queue is measurably slower), and `concurrency` is set so two
runs can never overlap.

Set these repository secrets (**Settings → Secrets and variables → Actions**):

`DATABASE_URL`, `GSC_TOKEN_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_REDIRECT_URI`

The runner needs a publicly reachable database host, and the same
`GSC_TOKEN_SECRET` the app uses. Dispatch it by hand from the Actions tab to
confirm the runner can actually reach the database before relying on the cron.

## Cost

Zero recurring infrastructure cost at pilot scale: Prisma Postgres free tier, and
the audit uses only first-party Google APIs (Search Console, PageSpeed Insights)
once connected. No paid data provider is required for anything currently built.

---

## The workspace

One page per site combining both halves, at `/sites/[id]`:

```
┌─────────────────┬─────────────────┬──────────────────┐
│ technical score │ opportunities   │ Search Console   │
│ 67/100          │ 12 prioritised  │ connect / sync   │
└─────────────────┴─────────────────┴──────────────────┘
   "What to do next" — ranked findings
     badge · score · evidence · stats · queries
     [compounded] also flagged by the technical audit
     "Do this" → the concrete change
     "How this was calculated" → the arithmetic
```

The compounded panel is the reason the two halves live together: when a page
carries both a CTR deficit and a technical issue, fixing only one half will show
no result, and a client who spends an hour on the title and sees nothing will
conclude the tool is wrong.

`/app` is a dashboard of all sites with their score, connection state and row
count.

---

# Part 2 — Search Console integration

Pulls performance data automatically instead of a manual CSV export.

## Setup

1. Google Cloud console → enable **Search Console API**
2. OAuth client (Web application), redirect URI:
   `http://localhost:3000/api/gsc/callback`
3. Put the values in `.env`:

```bash
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
GOOGLE_REDIRECT_URI="http://localhost:3000/api/gsc/callback"
GSC_TOKEN_SECRET="$(openssl rand -base64 32)"
```

Then click "Connect Search Console" on a site page.

**Set the OAuth app to "In production" status, not "Testing".** Testing mode
expires refresh tokens after seven days, so connections die weekly with no
error until they do.

## Connecting many client sites

**The unit of OAuth is a Google account, not a site.** One consent covers every
Search Console property that login can read.

```
GoogleAccount (one refresh token)
    └── PropertyAccess → many Sites
```

The obvious alternative — one connection per site — means re-running the
consent flow for every client, which does not scale past a handful. Instead:
connect once, then on each client's site page click **Attach property** and pick
the account you already authorised. No new OAuth round trip.

### Getting a client's domain into your account

Two routes, and they are not equivalent.

**Recommended — the client adds you as a user.** They add their own domain to
their Search Console, then add your Google account as a **Full** user. They keep
visibility of their own data, can see what you are doing, and can revoke you.

**Alternative — you verify their domain yourself.** You add their domain to your
own Search Console and verify by DNS TXT. This works with no code changes, but
the client cannot see their own data, and if they leave you are holding their
property.

Prefer the first. The cost is one favour-request per client; the second costs
trust.

### Limits

No hard cap on sites per account in the code. Practical constraints are the
hosting database and the nightly sync window, not the schema.

---

## Security posture

- **Read-only.** `webmasters.readonly` is the only Search Console scope that
  exists, and we add just `userinfo.email` to record which account authorised
  the connection. We never request write access to a client's property.
- **Refresh tokens are encrypted at rest** with AES-256-GCM (`src/lib/gsc/crypto.ts`).
  A database dump, backup or leaked query does not hand over the credential. The
  auth tag means a tampered token fails loudly rather than decrypting to garbage.
- **CSRF-protected.** The `state` value is stored in an httpOnly cookie and
  compared in constant time. Without it, an attacker could trick a user into
  connecting the attacker's Search Console account to their site record.
- **Verified before storage.** The property is checked for read access before
  anything is written, so a failed connect leaves no half-initialised row.
- **Disconnect deletes everything** — the token and all stored performance
  rows. No soft delete.
- **AI is opt-in per site.** Consent is explicit, versioned and revocable, and is
  enforced in `createStrategyReport` rather than only hidden in the UI.
- **Changing `GSC_TOKEN_SECRET` invalidates every stored connection.** You will
  have to reconnect each site. This is intentional; the alternative is accepting
  the new key while old ciphertext silently fails to decrypt.

---

# Part 3 — scheduled sync and trend

## Nightly sync

```bash
npm run sync:all
```

Syncs every connected site sequentially and exits non-zero if any failed, so a
scheduler surfaces the problem instead of reporting false success.

**Before relying on it:** the runner needs a reachable database, so
`DATABASE_URL` must be a public host. It also needs the same `GSC_TOKEN_SECRET`
the app uses, or it cannot decrypt the stored refresh tokens. The secrets live in
the repository settings.

## Trend

A single Search Console number is close to useless. "42 clicks" tells you
nothing; "42 clicks, up from 38" tells you whether the work is working.

`PageSnapshot` stores per-page metrics per day, which is what makes trend
answerable without re-querying Google every time someone opens the page.

Two design decisions worth knowing:

**Median, not sum.** The verdict compares median daily values across two
14-day windows, not window totals. A single day of 1,000 clicks — a news
mention, a bot spike — swings a 14-day sum by 700% and would let the tool
declare IMPROVING off one outlier. This was a real bug, caught by a test.

**Refuses to guess.** Below 14 days the direction is `UNKNOWN` rather than a
guess. Search Console data is lumpy, and calling a two-day wobble a trend is how
a tool convinces a client that their unmeasured work fixed something.

**Snapshots are an approximation.** Search Console returns one aggregate per
page+query for the whole window, not a day-by-day breakdown. A window total is
spread evenly across the days it covers. That is enough for trend detection but
is not per-day truth, and is commented as such in the code.

### Staleness

If a sync failed or data is more than three days old, the page says so. Showing
stale numbers as if they were current is worse than showing nothing.

---

# Part 4 — the strategy engine

An audit tells you what is wrong. It does not tell you what to do, in what
order, or whether it is worth doing. That second half is what a client pays for,
so it gets its own layer.

## The backlink question, answered honestly

**Google has never exposed a Links API.** The Links report in Search Console is
UI-only; there is no `searchconsole.googleapis.com/links` endpoint. So backlink
data cannot be obtained from Google for free, ever.

The competitors that do have it — Ahrefs, Semrush, Majestic — cost $99-199/month
because they crawl the entire web. That is not a cost we can optimise away; it
is the product. **Building a cheap Ahrefs clone would be a worse, smaller,
more expensive-to-run version of the same thing.**

What is available for free is far more useful than a link count:

| Question | Paid index | Free, first-party |
| --- | --- | --- |
| Which pages need links most? | Link gap analysis | Search Console position + impressions |
| Why is this page not ranking? | DR, TF, backlink counts | CTR deficit vs position |
| Is the page worth pushing? | Traffic estimates | Impressions and current CTR |
| What should we do first? | Consultant judgement | Scored opportunity list |

So the engine never answers "how many backlinks do you have". It answers
"which page gets the most traffic from the least work", which is the question
that was being asked all along.

## What it detects

Run against Search Console data (`src/lib/intel/`):

- **CTR deficit** — ranks top 5, clicks far below what the position should
  yield. *The cheapest win in SEO:* Google has already decided the page is
  relevant, so a title rewrite needs no content, no links, and no crawl wait.
- **Striking distance** — positions 5-20 with real impressions. One good push
  reaches page 1.
- **Cannibalisation** — several pages competing for one query, splitting
  signals. Fixed by consolidating and 301ing, not by tweaking.
- **Zero-click** — high impressions, near-zero clicks. Usually a featured
  snippet or AI Overview intercepting above the fold.

Every finding carries a `basis` string showing the arithmetic, and estimated
upside is marked as an estimate. Zero-click deliberately reports *no* upside
because position data cannot model it.

### Scoring

Impressions are log-scaled so a 10,000-impression page at position 8 outranks a
20-impression one without volume alone dominating. Striking-distance scores are
capped below 100 so they never tie with a CTR deficit worth more traffic. One
page yields at most one recommendation — contradictory prescriptions for the
same URL destroy trust in the whole report.

## Running it

```bash
npm run strategy -- https://techiadigital.com data/sample-gsc.csv "We build websites for SMEs"
```

The input is a Search Console export (Performance → Export). A sample is in
`data/sample-gsc.csv`. With `OPENAI_API_KEY` set, it also generates the written
strategy report.

```bash
npx tsx scripts/test-strategy-mock.ts   # verify the AI path without an API key
```

## The AI layer

`src/lib/intel/report.ts` builds the prompt and validates the response;
`src/lib/intel/strategy.ts` only does I/O. That split keeps the parts that
decide what we are willing to *say* separate from the parts that talk to a
network, and it makes the interesting logic testable without an API key.

The prompt is deliberately constrained. An LLM asked to "improve my SEO" will
produce a 40-point plan full of unlinkable tactics. Three requirements turn it
into an analyst:

1. **Rank by traffic per hour of effort.** A title rewrite recovering 300
   clicks/month outranks any link-building campaign.
2. **Cite only observed URLs.** Every brief is filtered against the URLs that
   actually appeared in the crawl or Search Console data. A hallucinated URL is
   stripped; if *every* brief cites invented URLs, the whole report is rejected
   rather than returned half-empty.
3. **List what you are not recommending.** A tool that only ever says "do more"
   is a content farm generator. Declining to recommend things is what makes the
   rest trustworthy — the sample run declines "build a backlink campaign" on the
   grounds that no link data exists and on-page fixes cost nothing.

Structured outputs (JSON schema, strict mode) are used rather than free-form
JSON, so the shape is enforced by the API rather than hoped for.

`OPENAI_STRATEGY_MODEL` overrides the model, but it is read once at module load,
so changing it needs a server restart. The default supports
`reasoning.effort`; do not point it at a model that does not, or the API returns
a 400.

### In the UI

"Generate strategy plan" on the site page writes a `StrategyReport`. Reports are
persisted rather than generated-and-discarded, because the useful question six
weeks later is "did we do what it said, and did it work?" — which needs the
recommendation and the trend data side by side.

The **declined** and **data-gap** sections get equal visual weight to the
recommendations. That is the point: a report that only says what to do is a
content farm generator, and the refusal to recommend things is what makes the
rest credible.

Without `OPENAI_API_KEY` the button is disabled and the ranked opportunities
still render — the analysis layer never depended on the model.

---

# Part 5 — commercial model

## Plans

Defined once in `src/lib/pricing.ts`. That file is the source of truth: the
pricing page renders from it, the FAQ renders from it, and the enforcement
checks are derived from the same limits, so the table and the code cannot drift
apart.

| | Trial | Personal | Agency |
| --- | --- | --- | --- |
| Price | £0 | £12/mo | £29/mo |
| Sites | 1 | 3 | Unlimited |
| Pages per crawl | 100 | 500 | 2,000 |
| Syncs per day | 1 | 4 | 24 |
| Connected properties | 1 | 3 | Unlimited |
| AI reports / month | 2 | 30 | Unlimited |
| Seats | 1 | 1 | 1 |

Crawl size is capped on every tier, including Agency, which is unlimited in
*sites* but not in pages per crawl. A crawl is real load on a third party's web
server, and an uncapped plan makes the tool cheap to point at a very large site
and expensive to serve.

## Enforcement

`checkSites`, `checkCrawlPages` and `checkAiReports` return
`{ allowed, reason }` rather than a boolean, because "upgrade" is only actionable
if the caller can say *which* limit was hit. The UI already has a pattern for
explaining a refusal, so it gets a sentence rather than a boolean.

## The plan column is an enum, and that is the point

`User.plan` used to be a `String`, which meant a typo could store a plan nobody
priced and the only symptom was an account quietly resolving to the trial. It is
now a Prisma `Plan` enum with exactly the three values the product offers:

```prisma
enum Plan { trial  personal  agency }
```

The database now rejects any other value. A test pins the enum against
`PLANS` in both directions (`pricing.test.ts`), so adding a tier to the pricing
model without a migration is a failing test rather than a runtime rejection
from the driver.

## Changing a customer's plan

There is still no checkout, so the `plan` column on `User` *is* billing. Two
paths reach it, and both apply the same rules:

**In the app** — `/admin/users` has a plan menu per row (see Part 10).

**From a terminal**, which is the right tool for the two cases the app cannot
cover: a customer who cannot sign in, and a mistake you need to undo:

```bash
npm run plans:set -- user@example.com personal
npm run plans:set -- user@example.com trial --trial-days 14
npm run plans:set -- user@example.com agency --trial-ends 2026-11-01
```

Both refuse unknown plan ids rather than resolving them to the trial, stamp
`trialEndsAt` whenever a trial is (re)issued, and clear it on paid plans so a
paid row can never also carry a trial date. New signups get `trialEndsAt` stamped
automatically by a Better Auth hook; accounts created before that display the
trial from account creation plus `TRIAL_DAYS`.

For one-off edits, Prisma Studio (`npm run db:studio`) or SQL works just as
well — the script is a guard-railed version of the same two columns, not a
separate system. Trial expiry is enforced by `src/lib/security/plan-gate.ts`, so
an expired trial's limits really do stop applying.

## What is not built yet

**There is no payment processor.** A plan is something a person applies after a
customer asks, not something a visitor can buy.

This is a deliberate line rather than an oversight. A card form that silently
does nothing is worse than no card form: it takes a customer's money-shaped
detail and produces a support ticket about it. The trial runs in full and the
limits are real, but there is no checkout to complete and no card details
collected. The pricing page says so on it rather than hiding it in a footnote.

Accounts, sessions and per-tenant site scoping all landed in Parts 7–9, and
limit enforcement landed with them. What remains is:

1. **Stripe.** Checkout Sessions per plan, a webhook to move the account's plan,
   and the customer portal for cancellation. `pricing.ts` already carries the
   plan ids this needs, and `UpgradeRequest` is the queue a webhook would
   resolve instead of an email.
2. **A paid-plan invoice trail.** Approving a request today records who approved
   it, when, and what it moved — enough to answer "why is this account on
   Agency", but not enough to be the system of record for money.

The admin console (Part 10) is what a real checkout would sit behind: it is
already the place plans are decided, and it already refuses to offer a tier that
is not in the pricing model.

---

# Part 6 — keyword opportunities

Tiers 1 and 2 of the keyword plan. Both are free and need no new dependency.

## Why this exists when backlinks do not

Backlinks were a flat no because the data only exists inside Google's ranking
systems. Keywords are different: what people type is observable, and Google
publishes some of it. So this is a coverage problem, not a scraping problem.

What this cannot produce is **absolute monthly volume**. Google exposes no
keyword-volume API that does not sit behind an active Ads account, and the paid
providers charge $50+/month for the privilege. Rather than invent a number,
`estimatedMonthlyClicks` is `null` whenever there is no Search Console impression
to reason from — null rather than zero, because null reads as "unknown" and zero
reads as "worthless".

## Tier 1 — what the site is about

Reads the crawl. Titles, h1/h2 headings and meta descriptions are the signals.

Headings were extracted at crawl time and thrown away until migration
`2_page_topics` added `Page.headings` (jsonb `[{level, text}]`) and
`Page.structuredTypes` (text[]). Storing them is what took tier 1 from two
signals to three.

Candidates are labelled `CRAWL` and shown with **no numbers at all** — no
impressions, no position, no estimate — because there are none. They are called
hypotheses in the UI. A tool that cannot distinguish a measured query from a
guessed one gets a client to write six months of content for nothing.

### Three filters that came out of testing against a live site

Each of these was added because the naive version produced a visibly broken
list on `techiadigital.com`. Measured on 25 crawled pages:

| | Topics found |
|---|---|
| Titles only (before this PR) | 23 |
| \+ all headings | 107 |
| \+ h1/h2 only | 69 |
| \+ demand weighting | 69, correctly ordered |

**Heading level, not heading index.** Weighting by position in the outline treats
the tenth heading as strongly as the first. The level is kept for this reason,
and h2 outranks h1 because an h1 restates the title.

**h3 and below are ignored.** They are the page's marketing copy as often as its
structure. Including them produced fragments like *"wherever business today help
grow there"* — five words, no subject, nothing anyone searches for.

**Headings that read as sentences are rejected.** Real examples from that crawl:
*"business online but growth still depends whatsapp personal socials"*. Capped at
8 words.

**Demand weighting.** A topic held by a page that has **never earned an
impression** is scored at 55%. This is the one filter that is measured rather
than linguistic: the heading exists, but a page nobody reaches is not evidence
that anyone wants that subject. It separates real service topics
(`premium business websites uk`, 44) from prose on dead pages (`why matters`, 24).

`structuredTypes` is stored but deliberately **not** used as a topic source.
schema.org types are single canonical words — `Service`, `FAQPage` — and the
single-word rule rejects every one of them. They say what kind of page this is,
not what it is about. An earlier version of this treated them as topics and the
signal could never fire.

### The list is capped

A 25-page site yields ~69 unverified topics. Measured `GSC` rows are never
capped, then 20 hypotheses, then a count of what was left out. Hiding a
hypothesis cannot lose a real finding, and the panel says how many it withheld
rather than silently dropping them.

## Tier 2 — what Google already shows us

Mines the site's own Search Console rows. This is first-party and measured,
which makes it higher quality than anything a third-party database can offer,
because it is not modelled.

The action is decided by **position first**, because position determines what
kind of work fixes it:

| Action | Condition | The fix |
| --- | --- | --- |
| `HELD_QUERY` | Top 5, zero clicks | Rewrite title and description |
| `PUSH_TO_PAGE_1` | Positions 6–20 | Strengthen the matching section |
| `WIN_CLICKS_BACK` | Top 5, far under expected CTR | Answer directly, snippet-shaped |
| `NEW_CONTENT` | No Search Console data at all | A content decision, not an optimisation |
| `HOLD` | Ranking and earning | Nothing |

## Tier 3 — autocomplete expansion

**Off by default.** Set `ENABLE_KEYWORD_AUTOCOMPLETE=true` to enable.

Expands a seed with a–z plus question prefixes against the undocumented endpoint
the browser itself uses, producing a long-tail tree of phrases people actually
typed. Verified live: `dental implants` returns `near me`, `cost`, `uk cost`,
`nhs`, `procedure`, `before and after`.

It is off by default for three reasons, and the first is not technical:

1. **Google's Terms of Service prohibit automated queries.** We already crawl
   users' own sites, which `robots.txt` handling and the SSRF guards make
   defensible. Sending requests to Google on a schedule from every customer
   account is using Google's infrastructure as a free API at our scale — the same
   line the discarded ads tool crossed.
2. **The endpoint is undocumented** and can change or rate-limit with no notice.
3. **Tiers 1 and 2 already cover most of it, better.** Tier 3 only adds value for
   long-tail phrasing the site has *never* ranked for.

Guards, all tested:

- Rate limited to 20 requests/minute (`src/lib/intel/http-guard.ts`). Refuses
  rather than queueing, so an expansion stops rather than blocking.
- Identifies itself as `teChiaSEO/1.0` rather than impersonating Chrome.
- `hl`/`gl` are sent explicitly. **They influence but do not pin geo** — a live
  `en-GB` request returned Mexico and Turkey suggestions alongside UK ones.
- A changed response shape fails loudly rather than returning `[]`, which would
  read as "no keywords exist".
- Scored 12, below every inferred topic and far below anything measured.
- Recorded with the seed that produced it, because "Google suggested this" is
  only a meaningful claim alongside what was typed to elicit it.

## No volume numbers, and that is deliberate

Google exposes no keyword-volume API that does not sit behind an active Ads
account. Rather than invent a number, `estimatedMonthlyClicks` is `null`
whenever there is no Search Console impression to reason from — null rather than
zero, because null reads as "unknown" and zero reads as "worthless".

## Running it

```bash
npm run strategy -- https://techiadigital.com data/sample-gsc.csv "We build websites for SMEs"
```

The input is a Search Console export (Performance → Export). A sample is in
`data/sample-gsc.csv`. With `OPENAI_API_KEY` set, it also generates the written
strategy report.

```bash
npx tsx scripts/test-strategy-mock.ts   # verify the AI path without an API key
```

## The AI layer

`src/lib/intel/report.ts` builds the prompt and validates the response;
`src/lib/intel/strategy.ts` only does I/O. That split keeps the parts that
decide what we are willing to *say* separate from the parts that talk to a
network, and it makes the interesting logic testable without an API key.

The prompt is deliberately constrained. An LLM asked to "improve my SEO" will
produce a 40-point plan full of unlinkable tactics. Three requirements turn it
into an analyst:

1. **Rank by traffic per hour of effort.** A title rewrite recovering 300
   clicks/month outranks any link-building campaign.
2. **Cite only observed URLs.** Every brief is filtered against the URLs that
   actually appeared in the crawl or Search Console data. A hallucinated URL is
   stripped; if *every* brief cites invented URLs, the whole report is rejected
   rather than returned half-empty.
3. **List what you are not recommending.** A tool that only ever says "do more"
   is a content farm generator. Declining to recommend things is what makes the
   rest trustworthy — the sample run declines "build a backlink campaign" on the
   grounds that no link data exists and on-page fixes cost nothing.

Structured outputs (JSON schema, strict mode) are used rather than free-form
JSON, so the shape is enforced by the API rather than hoped for.

`OPENAI_STRATEGY_MODEL` overrides the model, but it is read once at module load,
so changing it needs a server restart. The default supports
`reasoning.effort`; do not point it at a model that does not, or the API returns
a 400.

### In the UI

"Generate strategy plan" on the site page writes a `StrategyReport`. Reports are
persisted rather than generated-and-discarded, because the useful question six
weeks later is "did we do what it said, and did it work?" — which needs the
recommendation and the trend data side by side.

The **declined** and **data-gap** sections get equal visual weight to the
recommendations. That is the point: a report that only says what to do is a
content farm generator, and the refusal to recommend things is what makes the
rest credible.

Without `OPENAI_API_KEY` the button is disabled and the ranked opportunities
still render — the analysis layer never depended on the model.

---

# Part 7 — accounts, ownership and the free scan

## The tenancy boundary

`Site.ownerId` is the load-bearing change. Until it existed, `loadAllSites`
returned every site in the database to anyone who loaded the page — correct for a
single operator, and a data leak the moment a second customer appeared, because it
exposed one agency's clients' Search Console queries and audit history.

The rule now enforced throughout: **a site id alone is never sufficient authority
to read a site.** `loadAllSites`, `loadSiteOverview` and the audit route are all
scoped by owner.

`loadSiteOverview` returns `null` for both "no such site" and "not yours" — the
same answer on purpose, because distinguishing them is a free enumeration oracle
for site ids.

`Site.ownerId` is nullable, and that is deliberate. The migration cannot know who
should own rows that already exist, and assigning an owner by guess would be
worse than leaving them visibly unowned: a guessed owner then reads as a real
boundary, and a trusted-but-wrong boundary is a data leak. Unowned sites are
operator-visible and claimable.

### Sign-in

Self-hosted (Better Auth), in our own Postgres. A managed provider would be less
code but would put a vendor between an agency's tool and its clients' commercial
search data, and would add a per-user fee to a product priced for small
businesses.

Sessions are server-side rows, not signed JWTs, so a session can be revoked.
When an agency loses a client, "log that account out everywhere, today" has to
work.

Passwords are 12 characters minimum.

New environment variables:

```
BETTER_AUTH_SECRET      openssl rand -base64 32
BETTER_AUTH_URL         https://your-domain
DATAFORSEO_LOGIN        (optional — keyword volume, ~$0.06/1k phrases)
DATAFORSEO_PASSWORD
DATAFORSEO_LOCATION_CODE   2820 = United Kingdom
```

`BETTER_AUTH_SECRET` must be identical in every environment. Changing it signs
everyone out.

## The free scan

`/scan` — a URL and an email address, in exchange for a real ten-page audit.

This is the conversion mechanism. The competitor gates an email behind a Stripe
checkout, so nobody sees anything before paying; giving a genuine audit away
first is both better-converting and the honest version of the same funnel.

### Honest degradation

With no `RESEND_API_KEY` the scan still runs, still returns a working report
link, and says plainly that the email could not be sent. Collecting an address
and then silently not using it is the pattern this feature exists to beat.

The lead row is written **before** the email is attempted, so a provider failure
cannot lose the record.

### Consent

`marketingOptIn` is a separate unchecked box, distinct from the transactional
permission to receive the report they asked for. One pre-ticked box covering both
is the pattern that draws regulatory attention and wrecks deliverability.

### Hardened, because it is unauthenticated

The most exposed route in the app. The target goes through the crawler's SSRF
guards — verified against a running server for `127.0.0.1`, `localhost`,
`169.254.169.254` and RFC1918 ranges, all rejected.

**Rate limiting is not implemented.** It needs a shared store; an in-memory limit
is useless here because every serverless invocation gets a fresh one. This is the
first thing to add before the form is promoted.

### Wording rules for the report email

- **No fake urgency.** "Your site will lose traffic" is false and lands in spam.
- **No soft unsubscribe.** Transactional mail they requested; a fake one trains
  people to distrust the sender.
- **States the ceiling.** Verifiable from page source; not a ranking promise;
  says nothing about backlinks.

A test pins each of these, plus the escaping of page-derived text — a finding
message can contain a page title, and a hostile title would otherwise inject into
the email.

---

## Content briefs

**Not an article writer, and that is a considered refusal.**

Google's scaled content abuse policy covers "many pages generated for the primary
purpose of manipulating search rankings and not helping users", applied
identically to humans and to models. The data is not encouraging about the
alternative: of 220 sites publicly identified as AI-content customers, **54% lost
30%+ of peak traffic and 22% lost more than three quarters of it**. Meanwhile
86.5% of top-ranking pages contain *some* AI content.

AI-written ranks. AI-written **at volume with no editorial pass** collapses.
"Publishes daily, zero writing" is the exact fingerprint of the collapse.

So this builds a brief instead: a specific page, a specific query, the evidence
for why it is worth writing, and the observed material already on the site.

### Three signals, ranked by how much they prove

| Signal | Why |
| --- | --- |
| `UNDER_PERFORMING` | Impressions already earned, clicks not earned. Demand is **measured** |
| `COMPETITOR_GAP` | They have a page, you do not. Coverage, not demand |
| `UNCLAIMED_TOPIC` | Your own copy mentions it, nobody finds it. Weakest |

A competitor having written about something is weak evidence that it is worth
writing about, so that brief ranks below a measured shortfall and says so.

### The refusal is the feature

With no Search Console data this returns **nothing**, and says why. A brief
generated from a keyword list alone is a content farm generator with a nicer
interface.

Every brief carries a `limits` section stating what we do not know — for an
under-performing page, that we can measure the gap but cannot see into the page to
explain it.

---

## Keyword volume

The one source in this product that costs money, so it is metered, optional and
built to degrade to *nothing* rather than to an invented number.

### Why it is off by default

Google exposes no keyword-volume API that does not sit behind an active Ads
account. **DataForSEO** proxies Google's own Keyword Planner:

| | |
| --- | --- |
| Price | ~$0.06 per 1,000 phrases |
| Minimum | $50 top-up, credits never expire |
| Trial | $1 credit, no card |
| Figures | Google's own, not someone's model of Google |

At 300 phrases that is **six cents**. Cheap enough to enable, still a paid
account and a bill, so it stays opt-in.

The alternative — running a Google Ads account with token spend to read the API
directly — was rejected: it means operating an Ads account to serve a feature,
and without real spend it returns the useless "1K–10K" ranges.

### Never invented

`volume` is `null`, never `0`. Null means nobody has measured it; zero means
measured and found to be nothing. The UI renders "not measured", not a figure.

Verified against the live database with no credentials configured: no candidate
carries a volume, none report zero, all providers are null.

Every figure is attributed inline. A number with no source is not worth showing.

### Batching is the unit economics

$0.06 buys 1,000 phrases in one *task*. Asking one at a time costs 1,000x more
for identical data.

Batching started inside the DataForSEO adapter, which made it an implementation
detail rather than a guarantee — a test proved it, because a stub provider
received an unsplit list. It now lives in `fetchVolumes`, so any provider
inherits it. A mid-way failure keeps the batches that succeeded rather than
re-buying them.

### Storage

`VOLUME_TTL_DAYS` is 25 because Google's figure changes monthly. Nulls are stored
too, so a phrase the provider has no data for is not re-requested forever at
their expense.

### Four bugs the tests caught

- **CPC was being rounded** — it shared an integer coercion with volume, so £1.85
  became £2. A rounding error on a price is the one number this product must not
  quietly alter.
- **Competition read from a 0-1 index as 1 out of 100**, making every keyword look
  effortless.
- **`-1` is the provider's "no data" sentinel.** Read as a number it shows a
  keyword with minus one search a month.
- **A malformed response returned zero rows** rather than one null row per
  requested phrase — indistinguishable from "no data", and it got cached as if it
  were a measurement.

---

## Competitors

Crawl-based, not SERP-based, and the distinction is the whole design.

### Why it is built this way

Both sites go through the *same* crawler and the *same* rules, so the comparison
is genuinely apples-to-apples:

- "They have structured data on 40 of 60 pages. You have it on 2."
- "They cover four subjects you have no page for."
- "Their crawl found 12 broken internal links. Yours found 31."

The competitor's crawl is summarised and discarded, not stored as a full page
tree. That is both a storage decision and a posture one: it is our analysis, not
data we were given.

### What it cannot do

**It cannot say who ranks.** That is a SERP question and Google does not publish
SERPs. Anything claiming to know from a crawl who outranks whom is guessing, and
a guess in a client report is worse than silence. `CompetitorSerp` stores the real
answer when a provider is configured, and every feature works with that table
empty.

### Symmetry

The comparison reports gaps in both directions. A report that only ever says
"you are behind" is the vendor talking to itself, and a client who notices that
stops believing the rest of it.

### Two honesty checks, both added after a live run

**Crawl-depth caveat.** A real comparison against a SaaS competitor reported
"435 subjects you have no page for" — while comparing 25 of our crawled pages
against 60 of theirs. Much of that "gap" was simply pages we had not looked at.
A comparison now refuses to report a topic gap of more than 2:1 without saying
so.

**Subject matching tolerates inflection.** Without it, "dental implants" and
"dental implant cost" read as unrelated subjects — the most obvious way this
comparison could be wrong. Stem matching is conservative: five characters minimum,
so "cat" does not match "catalogue".

**Near-duplicate topics collapse.** An early run produced both "leados — most
CRMs store data" and "most CRMs store data" as separate subjects. Dedupe is by
token overlap, not exact string.

### Single-word topics

A short single word is navigation furniture ("home", "blog"). A *long* one is
often exactly the subject a competitor covers and you do not — "invisalign",
"implantdentistry". Those were being dropped, which is a false negative on a real
gap, so one-word topics are kept from eight characters.

---

## Known limitations

- No absolute search volume. See above.
- SERP scraping of "People Also Ask" is not attempted. It needs residential
  proxies to work reliably, which costs real money and adds a fragile
  dependency. Tier 3 autocomplete covers the same intent for free.
- **The free scan is not rate limited.** It needs a shared store — an in-memory
  limit is useless because every serverless invocation gets a fresh one. First
  thing to add before promoting `/scan`.
- **Email is not configured in production.** `RESEND_API_KEY` and `EMAIL_FROM` are
  unset, so scans return a working report link and say plainly that no email was
  sent. That is the intended degradation, not a bug.
- Email verification is off (`requireEmailVerification: false`) because no SMTP
  provider is configured. Turn it on in production — an unverified address cannot
  receive the transactional mail the product sends.
- Tier 3 is uncached, so an expansion refetches each time. It is gated behind an
  operator flag precisely because it is not cheap; a durable cache in
  `SuggestionCache` is the change to make before enabling it broadly. Google Keyword Planner needs
  an active Ads account; the paid alternatives start around $50. We do not
  invent these numbers — the `TargetKeyword` model leaves them null.
- Search Console data is now pulled automatically over OAuth (see Part 2). A
  CSV export path is retained in `src/lib/intel/gsc.ts` for offline analysis and
  for sites you cannot connect.
- No public API. The endpoints exist internally; an unauthenticated public API
  would be worse than none.
- Sitemap following is capped at one level of index.
- `NEXT_PUBLIC_SITE_URL` falls back to the deployment slug until set.

---

## Tests

255 total. The regression tests are the ones worth reading — each pins a bug
found during development:

- fractional average positions (`2.3`) must interpolate the CTR curve, or no
  CTR deficit is ever detected
- one page never yields two recommendations
- a cheap CTR win outranks a striking-distance page
- hallucinated URLs never survive
- a single outlier day must not be able to declare a trend IMPROVING
- a stored report that does not parse is dropped, not rendered half-broken
- no limit may loosen going up a tier, and one may not be advertised as
  unlimited when the code caps it
- a keyword's action is decided by position, never by click count alone
- a crawl-derived keyword shows no measurements and returns null, not zero, for
  unknown traffic
- autocomplete stays off unless `ENABLE_KEYWORD_AUTOCOMPLETE=true`, identifies
  itself honestly, and refuses rather than queueing when rate limited
- h3-and-below headings never become topics, and a topic on a page with no
  impressions is ranked below one on a page that earns them

### A note on what "tested" means

Fixtures are not the same as testing the integration. Several bugs in this
codebase shipped because the unit tests passed while the real API was never
exercised: `reasoning.effort` sent to a retired model, a response shape
rejected as invalid when it was valid-but-empty, a CSV percentage parsed after
the `%` was stripped, and a `property` query parameter Google can never send.

The pattern to avoid: verifying against a fixture where the real call should
have gone. Test against the live integration at least once before calling a
boundary done.

# Part 8 — interface, identity and the session funnel

A UI audit pass. Most of this fixes bugs that only showed up when the thing was
actually used in a browser, which is the recurring lesson of Part 7.

Every claim below was verified against the running app, not reasoned about. Where
a bug is described, the way it was found is recorded, because that is the part
worth keeping.

## The bugs that were there

### Two "Dashboard" links, and a logo that left the app

The app header rendered a hardcoded `<Link href="/app">Dashboard</Link>` next to
an `APP_NAV.map()` whose first entry was *also* Dashboard. Two identical links
adjacent to each other.

Separately, `Logo` defaulted to `href="/"`, so pressing the logo inside the app
navigated to the marketing homepage. "Home" meant two different places depending
on which control you pressed.

Fixed: one Dashboard link, from `APP_NAV`; the app logo points at `/app`.

### The homepage had no route to the app

When the marketing CTA was changed to `/scan`, the only remaining link to `/app`
was in the footer. A signed-in user landing on the homepage had no way to reach
their own dashboard.

Fixed: `SessionAwareLink` in the marketing header renders "Dashboard" to someone
with a session and "Sign in" to a stranger, in the same slot.

### Sign-out did not work at all

```tsx
<form action="/api/auth/sign-out" method="post">
  <button type="submit">Sign out</button>
</form>
```

A native form POST sends `Content-Type: application/x-www-form-urlencoded`.
Better Auth only accepts `application/json` and replies **`415 Unsupported Media
Type`**. The button looked functional, the request was sent, and the user stayed
signed in with no visible error — the 415 went to a form navigation the browser
discarded.

Found by clicking the button and reading the access log, not by reading the code.

Replaced with `SignOutButton`, which `fetch`es with the right header and then
calls `router.refresh()`. The refresh matters as much as the redirect: without
it Next keeps serving the cached server component tree and the header still
shows the signed-in email after the cookie is gone.

### The cookie notice never appeared in a background tab

`useEffect` waited on a `requestAnimationFrame` before showing the notice.

**rAF does not fire in a hidden tab.** Anyone who opened the site in a background
tab, or switched away while it loaded, would not see the notice until they
happened to focus the tab — at which point it would slide in unexpectedly.

The rAF was pointless to begin with: a freshly inserted element always runs its
CSS animation. Removing it fixed both problems.

Found because the audit browser tab was unfocused, which made the notice
impossible to see, and it turned out that was not an artefact of testing.

### The logo announced itself twice to a screen reader

`LogoMark` defaulted its `<title>` to "teChia SEO", and `Logo` rendered it
immediately before a wordmark reading "teChia SEO". Every screen reader
announced the logo as "teChia SEO teChia SEO".

Fixed by making the title opt-in rather than opt-out, so forgetting to suppress
it produces silence rather than a stutter.

### `<a>` nested inside `<a>`

The auth shell did `<Link href="/"><Logo /></Link>` while `Logo` defaults to
`href="/"` itself. Nested anchors are invalid HTML — the parser closes the outer
one and the DOM ends up with two links and an orphaned element.

Also switched `Logo` from a bare `<a>` to `next/link`. A raw anchor discards the
client-side router and re-downloads the bundles, which is a visible full-page
flash on every press for a signed-in user.

### Neither legal page had an `<h1>`

Both rendered their title as an `<h2>` and each section as an `<h3>`, so the
outline was `h2 → h3` with no `h1` anywhere. Both files had the same bug
because both had the same markup, so the markup is now shared in
`components/legal-page.tsx` and fixed once.

### The homepage title read `teChia SEO — Know what to fix first. · teChia SEO`

The root layout declares `title.template: "%s · teChia SEO"`, which is right for
inner pages (`Pricing · teChia SEO`) but re-appends the brand to a homepage title
that already contains it.

Fixed with `title: { absolute: ... }` on the homepage — the root of the site
should not inherit a template. Verified against
`node_modules/next/dist/docs/.../generate-metadata.md`.

## Scans now follow you into your account

The gap worth the most work: somebody runs a free scan, gets a report, is
interested, signs up — and their dashboard is empty. The scan they just ran
belongs to nobody. That is the worst moment in the funnel, because they have
already given you an email address and a minute of waiting.

`POST /api/claim` attaches those scans. It matches on **email address**, from the
`Lead` rows the scan already wrote:

- A cookie set at scan time only works in the same browser, which is exactly the
  case where the user least needs help remembering.
- "Claim the most recent unowned site" guesses, and two people on a shared office
  machine race for it.

Email matching cannot claim someone else's site, because writing a `Lead`
required typing an address you control.

Sites are attached with `updateMany` behind an `ownerId IS NULL OR ownerId = me`
condition rather than a bare `update`, so auditing a domain another account owns
cannot silently transfer their audit history. When that happens the endpoint says
so instead of reporting a silent zero.

The result is shown once on the dashboard via `ClaimNotice`, carried in
`sessionStorage` — `localStorage` would greet the user with it again tomorrow.

Verified end to end: seeded a `Lead` for a new address against an unowned site,
signed up through the browser, and the site arrived with the notice.

## `?next=` is now honoured, and cannot be used to phish

`/app` redirects to `/signin?next=/app` when there is no session, but the form
ignored `next` and always went to `/app`. Support was added — carefully, because
the naive version is an open redirect:

```
https://our-real-site.com/signin?next=https://evil.example/login
```

The victim types their real password into our genuine form, we sign them in, and
bounce them to a convincing fake dashboard that asks for the password again. The
capture happens on a domain they have no reason to distrust, because we sent them
there.

`safeNext` in `src/lib/auth/next.ts` accepts a value only when it is a single
string, starts with one `/`, is not `//`, and contains no `\`. That last one
matters: browsers normalise `\` to `/`, so `/\evil.example` would otherwise slip
through a check that only looks for `//`.

Sanitised on the server so there is one implementation and one test file.
Verified against a real sign-in with a hostile `next`: the user landed on `/app`,
not the attacker's host.

## Interface work

### Fonts

The stack was `ui-sans-serif, -apple-system, ...`, which renders differently on
every OS — which is a large part of why the marketing pages and the app felt
like two products.

Now Inter (variable) and JetBrains Mono, self-hosted at build time by
`next/font`. Variable so weights 400–700 are one file rather than one per weight.
JetBrains Mono rather than generic `ui-monospace` because scores and impression
counts are set in columns and real tabular figures keep them aligned.

13 `.woff2` files land on disk (~300K) but each carries a `unicode-range`, so a
Latin page downloads one or two, not all thirteen. The literal system stack is
kept after the token so a font-load failure degrades rather than blanks.

**Risk to know about:** `next/font/google` fetches at build time. This network has
been flaky, and a build that cannot reach Google fails. If that ever bites, the
fallback is `next/font/local` with downloaded files.

### Contrast, measured rather than eyeballed

Lighthouse flagged `.step-n` at **2.57:1** against a required 4.5:1 — accent blue
on a dim blue three steps away. Light-on-dim measures 6.76:1.

The link failure is more interesting, because the obvious fix does not work.
`link-in-text-block` needs 3:1 between the link and surrounding text. The accent
blue against the muted grey measures **1.05:1**; lightening the link to the palest
blue still recognisably ours reached only **1.59:1**. No colour in the palette
closes that gap, because both are mid-lightness. So the fix is an underline —
the non-colour distinction WCAG 1.4.1 actually asks for — applied to links in
prose so standalone nav links and buttons keep their undecorated look.

### Motion

Three rules, applied throughout:

1. **Motion explains state, it does not decorate.** A card lifts when it can be
   pressed; a notice slides in because it just appeared and would otherwise be
   missed.
2. **Nothing animates on load.** No fade-ups as the page renders. Content that
   appears is content the reader is waiting for.
3. **Short.** 160ms for feedback, 260ms for something entering the page.
   Anything slower reads as lag.

All of it is inside `prefers-reduced-motion: no-preference`, and the hero's large
soft glow is dropped outright under `reduce` rather than merely not animated —
large gradients are a known vestibular trigger.

Also added: a single fluid `clamp()` type scale, a `72ch` measure on prose,
`:focus-visible` rings on everything focusable, dark scrollbars, and `::selection`.

### Cookie notice, and the policy behind it

We set exactly one cookie, the session cookie, without which sign-in cannot work.
Under UK and EU rules strictly necessary cookies need no consent.

So this is deliberately **not** a consent dialog with Accept/Reject gating the
page. There is nothing to reject — no analytics, no tag manager, no pixel, no
retargeting, no third-party script. A dialog offering to refuse the only cookie
we set would be theatre, and would put a login form behind a click.

It is a transparency notice instead: what we set, why, how to refuse it, and a
link to the policy. Dismissal is remembered in `localStorage`.

Section 8 of the privacy policy now names the actual cookie
(`techia-seo.session_token`), states that it holds a session id and nothing else,
and covers the two storage keys. The old text said analytics "if added, will be
cookie-free and IP-stripped" — a promise about a thing that does not exist.

### The policy also claimed a deletion that does not exist

Found while deleting the test account created for the claim-flow check.

Sections 1, 4 and 6 said **"You can delete everything by disconnecting"** and
**"click Disconnect and it is gone"**. `unlinkSite` removes the property link and
that site's Search Console rows. It does not remove the account, the site, the
audits, the findings or the reports — all of which survive.

Corrected in all three sections, with an explicit table of what each action
removes. A privacy policy that overstates your own deletion rights is worse than
one that admits the process is manual.

### `Site.ownerId` is `onDelete: Cascade`

Deleting a user deletes their sites, and by cascade their crawls, findings,
snapshots and Search Console rows. That is the correct behaviour for a GDPR
erasure request and is now what section 4 says happens — but it was previously
undocumented, and it was discovered by watching a site vanish during test cleanup.

Two consequences worth knowing:

- **No code path deletes a `User` today**, so this is latent rather than live. It
  becomes a hazard the moment self-service account deletion is added, which is the
  natural next feature.
- `Lead.ownerId` is `onDelete: SetNull`, so the record that someone asked for a
  scan survives account deletion — but its `crawlRunId` then points at a row that
  no longer exists. `/api/claim` degrades safely (the id simply matches nothing),
  which is worth preserving if that code is ever touched.

## Verified

| | |
|---|---|
| Lighthouse, all public pages | accessibility 1.00, best practices 1.00, SEO 1.00, zero failures |
| Tests | 409 passing, 24 files (+8 for `safeNext`) |
| Typecheck | clean |
| Build | clean |
| Claim flow | seeded `Lead` → signed up in-browser → scan arrived with its notice |
| Tenancy | another tenant's site still returns 404; no client domains in HTML |
| Sign-out | `415` → `200`, lands on `/` with "Sign in" restored |
| Open redirect | `?next=https://evil.example/steal` lands on `/app` |
| Fonts | Inter loaded, self-hosted, no layout shift |

`/app` now redirects to `/signin` when there is no session. Previously it rendered
a dashboard whose every action 401s, which reads as a broken product rather than
"you are not signed in".

## Still not done

- **`/api/leads` is not rate-limited.** It needs a shared store; in-memory
  limiting does nothing on serverless.
- **There is no self-service account deletion.** Deletion is an email request, and
  it cascades to every site, audit and finding. Adding a delete button means
  deciding what "delete" prompts with first — this is irreversible and there is no
  undo, because nothing backs the data up except the nightly dump.
- **`RESEND_API_KEY` / `EMAIL_FROM` are unset**, so the free scan returns a
  working report link and says no email was sent. This is still the highest-value
  thing to fix, because the free scan is the conversion mechanism.
- **No screenshots or visual regression tests.** The interface was audited by
  reading the DOM, computed styles and the accessibility tree, which catches
  semantics and contrast but not whether a layout looks wrong.
- **Mobile was not audited.** Only a 360px viewport-width overflow check was run
  per page; no touch-target sizes, no orientation, no real device.

# Part 9 — shared scans, password recovery, and a hole in the API layer

Seven reported issues. Five were small. **Two were not**, and one of those is the
most serious defect found in this codebase so far.

## The API layer had no authentication on eight routes

While fixing the reported items I audited every route handler, and found that
**eight `/api` routes had neither a session check nor owner scoping**:

| Route | Unauthenticated effect |
| --- | --- |
| `GET /api/gsc/properties?mode=accounts` | Every connected Google account: id, email, last error. **No id required.** |
| `PUT /api/gsc/properties` | Given any `accountId`, dumps that account's entire Search Console property list — an agency's whole client portfolio. |
| `GET /api/gsc/properties?siteId=` | Connected account email, property URL, last sync, last error, plus a fresh OAuth URL. |
| `GET /api/gsc/connect` | Starts an OAuth handshake for any site id. |
| `POST /api/gsc/disconnect` | **Deletes** any tenant's Search Console connection. |
| `POST /api/gsc/sync` | Triggers a sync on any site, spending that tenant's Google quota. |
| `GET/POST /api/consent` | **Grants or withdraws AI consent on another tenant's client site** — forcing their commercial data through a provider they declined. |
| `GET /api/strategy`, `POST`, `DELETE` | Reads another tenant's keyword and competitor analysis; spends OpenAI tokens; deletes their reports. |
| `GET /api/audits/[id]` | Any crawl's findings. |

The first two chain into a full disclosure in two unauthenticated requests:

```
GET /api/gsc/properties?mode=accounts   →  every Google account id + email
PUT /api/gsc/properties {accountId}     →  that account's full client property list
```

### Why it survived a tenancy audit

There is **no middleware**, and authorisation in this codebase is opt-in per
handler. The page routes were all correctly scoped — `loadOwnedSite` does its job
and `loadAllSites` filters by owner — so the tenancy leak fixed in Part 7 really
was fixed. But `loadOwnedSite` had **never been called anywhere**, because the
JSON handlers never used it, and no test ever called those endpoints without a
session. The page layer being right made the API layer's absence invisible.

### Fixed

- `src/lib/auth/api-guard.ts` — `requireApiUser()` / `apiUserId()` / `ownsSite()`,
  with the table above in the module doc so the next reader knows what this is.
- Every route above now requires a session **and** an owned site.
- `linkProperty` takes a **required** `ownerId`. It was previously resolving the
  site by `origin` alone, so with origins no longer globally unique an absent
  owner would have attached a Search Console link to whichever account matched —
  precisely the leak Part 7 closed, reopened by this change. Required rather than
  optional for that reason.
- The OAuth callback now also checks the session. It was already protected by the
  `state` cookie, but it exchanges an authorization code, so relying on one
  upstream check is thinner than it looks.

### A regression test, because "we fixed them all" is not a test

`api-routes-require-auth.test.ts` walks `src/app/api` and fails if any handler
neither calls an auth helper nor appears in `PUBLIC_ROUTES` with a written reason.

It is structural rather than behavioural on purpose: the failure mode is a
handler that never considered auth, which no unit test would reach. It also
fails if an allowlist entry is stale, and if a route is allowlisted *and*
guarded — that means one of the two is lying.

Verified it actually bites by stripping the guards from `api/strategy` and
watching it fail, rather than trusting a green run.

## Many accounts may now scan the same website

`Site.origin` was globally unique, so the platform held one row per domain. A
second account auditing a domain another account held collided with it, and
`/api/audits` answered **409**:

> That site is already registered to another account. Each account audits its
> own sites.

That is wrong for this product. Two agencies auditing the same client's domain
is ordinary — often the entire reason to buy a second opinion — and refusing it
means telling one of them they may not look at a site they were explicitly asked
to audit.

The refusal was also **wrong about the risk it claimed to manage**. What needs
protecting is each account's Search Console data, tokens, consent and history,
because that is a agency's clients' confidential commercial information. The
crawl output of a public web page is not confidential — either agency can fetch
it themselves. So the fix is to give every account its own row and share nothing.

`origin` loses `@unique`; uniqueness moves to `(origin, ownerId)`.
`resolveSiteForScan` is the only writer.

**The anonymous case always creates a new row**, even for an origin already
scanned. Reusing an unowned row would mean two strangers scanning `example.com`
land on the same row, and whichever signed up first would capture it — leaving
the other to be told their scan "belongs to another account". A fresh row per
anonymous scan is one extra row and no ambiguity. Postgres treats NULLs as
distinct inside a unique index, which is what makes this work.

A signed-in user reuses their own row, which is what makes crawl history and
trends comparable across runs. Concurrent duplicates are resolved by catching
`P2002` and re-reading, so a double-clicked audit button is a success rather than
a 500.

Verified against the real database: two accounts and one anonymous row all hold
`https://techiadigital.com` simultaneously, and a duplicate `(origin, ownerId)`
is rejected.

The claim message was rewritten too. It used to read *"they belong to another
account. Each account keeps its own sites."* — describing a bug as though it were
the design. It now names the actual cause (the same email scanned twice, earlier
sign-up took both) and tells the user what to do.

## The smaller fixes

**"Open the report" 404'd in local development.** `free-scan.ts` built an
absolute URL from `SITE_URL`, which defaults to the production deployment, so
the button pointed at `oc-seo.vercel.app/scan/<id>` — a crawl that does not exist
there. It now returns a root-relative path and the browser resolves it against
whichever host served it. `SITE_URL` is still correct for canonical URLs, the
sitemap, `metadataBase` and Open Graph, which must be absolute and production.
The email gets the absolute form, derived separately. Verified: the link's `href`
is `/scan/<id>` and resolves to `localhost:3000`, and the report renders 33
findings.

**The name field's placeholder was "Chia Carlyle"** — a real person's name. It
reads as though the field is pre-filled with the site owner, which is odd for
every other user and quietly identifying for one. Now "Your name".

**The company is teChia Digital Solutions**, not "teChia Digital". Changed in
`brand.ts` (the single source of truth), the `<meta name="author">`, both legal
documents and `BRAND.md`. The footer credit is not a place to be casual about who
is contracting.

**"Dashboard" is gone from the app nav.** Removing the duplicate link from the
markup was not the end of it — the report came back as *"I am already in the
dashboard but I am still seeing the dashboard navlink"*. Because the logo is the
app's home link and points at `/app`, keeping "Dashboard" in `APP_NAV` is the
same duplication wearing a different hat. The logo is now the only route back.

**Password fields have a show/hide toggle.** `aria-pressed` rather than a
swapping label, so the button's name does not change when pressed; only `type`
flips, so the caret and any IME composition survive; `autoComplete` untouched.

Building it introduced an a11y regression I caught and fixed: rendered inside the
page's usual wrapping `<label>`, the new `<button>` landed *inside the input's
label*, so the accessible name became `"Password 👁 Show password"`. A label may
contain at most one labelable element. `PasswordInput` now renders its own label
with an explicit `htmlFor`/`id`, making the button a sibling. Confirmed fixed:
the name is `"Password"`.

## Password recovery

`/forgot-password` and `/reset-password`, wired to Better Auth's
`request-password-reset` and `reset-password`, with a `sendResetPassword`
callback through the existing email seam.

**No account enumeration.** The endpoint returns an identical body for known and
unknown addresses, and pads the unknown path with a dummy token generation and a
database lookup to blunt timing analysis — both are Better Auth's behaviour. The
form therefore shows exactly one success message regardless of outcome, and says
*"if that address has an account here"*. A page that said "we can't find that
address" would let anyone test whether a prospect is a customer.

**A delivery failure is logged, never returned.** By the time `sendResetPassword`
runs, the endpoint has already answered the user. Reporting "we could not send
your reset email" would itself be an account-existence oracle. So the failure
goes to the server log, where the operator can see it:

```
[email] no provider configured; would have sent "Reset your teChia SEO password" to …
[auth] password reset email not delivered to …: Email is not configured on this deployment.
```

**The sign-in password-length check was removed.** It ran in both modes, so a
wrong short password on sign-in produced "Passwords need at least 12 characters"
— misdescribing the problem and confirming the policy to someone probing an
address that might not be registered. Sign-up still enforces it locally; sign-in
defers to the server's neutral error.

Verified end to end against a real account: a short reset password is refused
(`PASSWORD_TOO_SHORT`), a valid token resets it, the new password signs in
(200), the old one fails (401), and `/reset-password` renders a usable recovery
path for an expired link rather than a dead form.

## Verified

| | |
| --- | --- |
| Tests | **426** passing, 25 files (+17 new: 8 `safeNext`, 9 route-auth) |
| Typecheck / build | clean |
| Lighthouse, all pages incl. the two new ones | accessibility 1.00, best practices 1.00, SEO 1.00, zero failures |
| Route-auth test | fails when a guard is removed — checked, not assumed |
| Shared scans | two accounts + one anonymous row hold the same origin; duplicate `(origin, ownerId)` rejected |
| Report link | `href` is relative, resolves to localhost, report renders |
| Password reset | full flow against a real account; enumeration-safe on both branches |

## Still not done

- **Password reset cannot actually send yet.** `RESEND_API_KEY` and `EMAIL_FROM`
  are unset, so the flow completes and logs a delivery failure but no mail goes
  out. This is the same missing key as the free-scan email, and it is now blocking
  two features rather than one — still the highest-value fix.
- **`/api/auth/request-password-reset` is not rate-limited.** Without a shared
  store it can be used to bomb a third party's inbox. In-memory limiting does
  nothing on serverless. Needs the same work as `/api/leads`.
- **No self-service account deletion**, and `Site.ownerId` is `onDelete: Cascade`
  (Part 8).
- **Verification tokens are not swept.** `Verification` rows accumulate; Better
  Auth expires them on use, but there is no cleanup job.

---

# Part 10 — the admin console

Until this landed, answering "which plan is this customer on" meant opening
Prisma Studio or remembering `npm run plans:set`. Every operational question had
a database query behind it, and the only way to grant someone access to the
product's internals was to edit a boolean column by hand.

`/admin` is now that surface: four live counts and three places to act.

| Page | What it is for |
| --- | --- |
| `/admin` | Counts — accounts, requests waiting, trials ending this week, sites |
| `/admin/users` | Every account, with a plan menu per row |
| `/admin/requests` | Upgrade requests with approve / reject |
| `/admin/sites` | Every site, its owner, its latest crawl |
| `/admin/admins` | Who holds the admin role. **Superadmin only** |

## Two roles, and why there are exactly two

**Admin** (`User.isAdmin`) can move plans, close upgrade requests and read every
site. It is granted in Prisma or from `/admin/admins`. There is no signup
checkbox, no self-service promotion, and no public endpoint that can set it.

Admin is *not* the same power as the pre-existing `isOperator` flag, and the two
are deliberately separate. `isOperator` widens the tenancy scope on site
deletion, competitor lookups and Search Console property listing — it is the
broadest privilege in the product. Admin cannot delete anyone's site. Keep them
that way unless you have a specific reason not to.

**Superadmin** is one account named by the `SUPERADMIN_EMAIL` environment
variable. It is the only role that can grant or revoke admin.

The superadmin is resolved *from the environment on every read*, not from a
column. Two consequences, both deliberate:

- **It cannot be locked out.** If every `isAdmin` row is lost, or the last admin
  is demoted, the env-named account still reaches the console. The flag is
  belt-and-braces for everyone else.
- **It cannot be revoked through the app.** `/admin/admins` shows that row with
  no toggle, and `setAdminFlag` refuses to clear it. A control that appears to
  work and does not is worse than no control, and a demotion that silently fails
  is how an operator ends up believing a former superadmin is powerless.

`SUPERADMIN_EMAIL` must be an address that has actually signed up. The role is
granted on read, so an address with no `User` row has no login to be granted to.

```bash
# The recovery path, and the bootstrap path. Both are guard-railed:
# refuses an unknown account, refuses to clear the superadmin.
npm run admin:set -- user@example.com on
npm run admin:set -- user@example.com off

# Create the superadmin's login, or rotate its password.
npm run admin:bootstrap              # prompts, muted
npm run admin:bootstrap -- --stdin   # for CI or a piped secret
npm run admin:bootstrap -- --create  # provision an address that never signed up
```

### Why the superadmin password is not an environment variable

`SUPERADMIN_PASSWORD` was the obvious next step after `SUPERADMIN_EMAIL` and it
was rejected, for one decisive reason: **the app would have to be able to read
the plaintext.** A password in a config file has to be usable as a password, so
every env leak — a crash dump, a support bundle, an `/api/debug`-shaped mistake
— hands over a superadmin login instead of a useless hash. A scrypt hash in env
is marginally better and still wrong, for a sharper reason: **write access to
the environment would become password-reset capability**, which is strictly more
power than holding the password. There is no version of "the password is in the
environment" that is not a standing credential.

`npm run admin:bootstrap` gives the capability that was actually wanted —
provision the superadmin and rotate its password without a database GUI — with
no standing secret anywhere. The password is typed at the terminal, hashed
immediately by Better Auth's own `hashPassword`, and never written to a file, an
env var or a log. `SUPERADMIN_EMAIL` stays the single source of truth for *who*
the superadmin is; the command refuses to run without it, and refuses to create
an account for an address that has never signed up unless you pass `--create`.

## Creating and deleting accounts

Superadmin only — not merely admin. Creating an account is how you get into the
product, so it belongs to the authority that can grant admin and to no lower
one.

**Create** generates a 20-character password and shows it **once**. It is never
stored in plaintext and there is no way to read it back, so the UI presents it
as final rather than implying it can be retrieved. If the operator loses it, the
answer is a reset, not a lookup. New accounts are **not** email-verified,
because nothing has proved they control the address — claiming otherwise would
leave a password reset as the only remaining proof.

**Delete** cascades, and permanently: `Site.ownerId` is `onDelete: Cascade`, and
`Site` cascades to `CrawlRun`, `PageSnapshot`, `QueryPerformance`,
`TargetKeyword`, `StrategyReport`, `SyncRun`, `Competitor`, `CompetitorSerp`,
`KeywordMetric` and `PropertyAccess`. One `User` row therefore destroys every
site that customer owns, every crawl of it, every stored page and every strategy
report they ever generated. Three accounts are refused outright:

| Refusal | Why |
| --- | --- |
| the superadmin named by `SUPERADMIN_EMAIL` | deleting it leaves the environment naming an account that does not exist |
| the account you are signed in as | self-deletion from the session you are signed in with is how an operator locks themselves out mid-task |
| the last admin | fewer than that and nobody can promote anyone again |

The exact address must be typed to confirm — not a prefix, not a substring. And
the control shows the inventory first, so the operator knows what is about to go.

One consequence worth stating: `GoogleAccount` is keyed by the Google address,
not by `userId`, so those rows **survive** an account deletion with their
encrypted refresh tokens intact. Re-linking works if the same Google address
connects again. That is a deliberate choice — dropping the row would revoke a
token the person did not ask us to revoke — but it is not obvious, so the UI
says it rather than leaving the operator to guess.

The refusals live in `src/lib/admin/accounts.ts` and are duplicated in the
buttons. That is not redundancy for its own sake: the button is the affordance,
the module is the enforcement, and an HTTP request can walk past the first.

## The guards, and the one that was wrong first

`src/lib/auth/admin-guard.ts` exports four functions, and the split between them
is load-bearing:

| | Pages | API |
| --- | --- | --- |
| Admin | `requireAdminUser` → redirect | `adminApiUser` → **403 JSON** |
| Superadmin | `requireSuperadminUser` → redirect | `superadminApiUser` → **403 JSON** |

The first version used the redirecting guard in the API routes. That was a real
bug, not a style question: `fetch` follows a redirect by default, so an API
route answering `307` sent the client to `/signin`, which serves **200 with an
HTML body**. The client saw `response.ok === true`, called `router.refresh()`,
and reported a saved plan that had never been saved. The only symptom would have
been a plan that quietly did not move.

Every admin control now checks `response.ok` and shows the server's own error
in the cell that failed, and none of them flip their label before the server
confirms — this is billing and privilege, where an optimistic update that is
wrong is worse than a slow one.

Refusals are logged, with the route that was tried and the caller's address:

```json
{"event":"auth_denied","surface":"admin","route":"admin/users/plan","email":"…"}
```

An admin reaching for `/admin/admins` logs at `info` — that is an admin who has
not been told they cannot do it. A signed-in non-admin reaching any admin route
logs at `warn`, because that is what a hijacked session probing for a way in
looks like, and nothing else in the logs would show it.

## Upgrade requests are a queue now

`/api/upgrade-request` writes an `UpgradeRequest` row **before** it sends the
email. The queue is the mechanism; the email is the notification that someone
should look at it. When the mail provider is unset, rate-limited or broken, the
request still exists and the customer is told exactly that — the old behaviour
deleted nothing because there was nothing to delete, and it claimed the request
was "logged in the server log", which is not a queue anyone works from.

The customer picks the tier. The profile page renders one button per tier they
could actually move to, with the price in the label, because "Upgrade" with no
target leaves the choice to the customer's guesswork and the admin to guess which
tier they meant — and approve moves the plan.

Approve and reject are one transaction (`src/app/api/admin/requests/route.ts`):

- **Approve** moves the account to the requested tier and closes the request.
  Half-applied is not representable: either both commits or neither does.
- **Reject** closes the request and never touches the account.
- Approving an already-closed request is `409`, not a second success, so two
  admins with the same row open cannot both believe they moved it.

## What the plan menu cannot do wrong

The options in `/admin/users` are rendered from `PLANS`, not typed out, so the
tiers on screen are the tiers the pricing page advertises and the tiers
`plan-gate.ts` enforces. There is no fourth place to add a plan by hand, and the
select cannot produce a value the database would reject.

Moving to Trial restamps the clock; moving to a paid tier clears `trialEndsAt`,
so a paid row can never carry a trial date. Both rules live in the API route and
in `plans:set`, not in the UI, so a second caller cannot skip them.

## Verified

Against a real database and a real session, not by reading the code:

| | |
| --- | --- |
| Tests | **601** passing (33 new: 15 admin role rules, 15 account lifecycle guards, 1 plan-enum contract, 2 others) |
| Typecheck / build | clean |
| Anonymous → any `/admin` page | 307 to `/signin?next=/admin` |
| Signed-in non-admin → `/admin` | 307 to `/app`; API 403 JSON, no redirect |
| Non-admin → admin API | 403 and an `auth_denied` event naming the route |
| Request → approve | plan moves, `trialEndsAt` cleared, row `approved` |
| Request → reject | row `rejected`, plan **unchanged** |
| Approve twice | 409 "no longer open" |
| Grant admin as superadmin | 200; that account then reaches `/admin/users` but `/admin/admins` redirects |
| Grant admin as a plain admin | 403 |
| Revoke the superadmin | 400, refused in the app and in `admin:set` |
| Unknown plan / `plan: "trial"` on upgrade | 400 with the reason |
| Failed fetch in every control | error shown in the row; label does not flip |
| `admin:bootstrap` rotation | old password 401, new password 200, role still resolves |
| `admin:bootstrap` on an unknown address | refuses without `--create` |
| `admin:bootstrap` on a short password | refuses, minimum 12 |
| Created account signs in | 200 with the returned password; reaches `/app`, 403 on `/api/admin/*` |
| Created account's ids | `accountId === user.id`, 32 chars, `credential` — what Better Auth looks up |
| Created account's stored password | scrypt envelope, never the plaintext |
| Created account's email | normalised to lowercase before insert |
| Delete: prefix / substring of the address | 400, refused |
| Delete: exact address, different case and padding | accepted, by design |
| Delete: superadmin / yourself / last admin | 409, refused in all three, and 403 for a non-superadmin caller |
| Delete cascade | user, site and crawl all confirmed gone afterwards |
| Delete inventory | matched reality (1 site, 1 crawl) before the confirm |
| Non-superadmin view | no create form, no delete column, plan editor still present |
| Audit | `admin_user_created` and `admin_user_deleted` with the actor and the counts |

## Still not done

- **Deleting an account is not reversible and there is no trash.** The cascade
  is permanent by design — a soft delete across eleven tables is a second schema
  to keep correct — but "no undo" is a real operational limit. The guards stop
  the catastrophic cases; nothing stops a correct deletion of the wrong account.
- **No invitation.** A created account gets a generated password that a human
  must pass on. The right flow is an emailed invite, which needs
  `RESEND_API_KEY` — already the single highest-value missing key, and now
  blocking three features rather than one.
- **No audit history for plan changes.** Creating and deleting an account writes
  a log line, but there is no table of who moved which account, when. Deletion in
  particular is destructive and the only record is stdout JSON.
- **No search or paging.** Users and requests are capped at 200 rows and say so
  on screen. At a few hundred accounts the honest fix is search, which is a
  feature with its own tests.
- **Admins can read every site's data but cannot delete it.** The site list is
  read-only by design. Cross-tenant deletion, competitor lookups and Search
  Console property listing stay behind the pre-existing `isOperator` flag, which
  is the broadest privilege in the product. Admin was deliberately *not* bundled
  with it: an admin who fat-fingers a site id cannot remove a customer's data.
  Whether an admin should ever be able to act on another tenant's site is a
  product call, not a technical one.
- **The upgrade queue is still a human handoff.** Approving moves a plan without
  taking payment. That is correct while there is no checkout (Part 5) and wrong
  the moment there is one: the approve button must become the webhook's job
  before a card is ever charged.

---

# Part 11 — the email console

## What was actually blocked

Three features depend on `RESEND_API_KEY`, and all three failed **silently**, in
ways that were indistinguishable from each other:

| Feature | Degradation | How bad |
| --- | --- | --- |
| **Password reset** | The flow reports success and nothing is sent | **Worst.** An account that cannot be recovered into, with nobody alerted |
| **Free scan report** | The scan runs and the report is on screen | Visible |
| **Upgrade notices** | The queue exists but nobody is told to work it | Silent |

The password reset is the one that mattered. Its failure is deliberately hidden
from the user — telling someone "we could not send your reset email" is itself an
account-existence oracle — which meant the only place the truth existed was
stdout. "Password resets are broken" was not knowable from the product.

Four states all produced the same useless message:

1. No `RESEND_API_KEY`.
2. No `EMAIL_FROM`.
3. `EMAIL_FROM` on Resend's shared `onboarding@resend.dev`, which delivers
   **only to the address owning the API key**. Configured, and useless for every
   customer.
4. `EMAIL_FROM` on a domain not verified in Resend, so every send is rejected.

Buying a domain and setting `EMAIL_FROM` to it does **not** fix this. The domain
also has to be verified in Resend, and SPF/DKIM are DNS records this application
cannot read.

## The readiness report

`src/lib/email/readiness.ts` tells those four apart, and separates two kinds of
bad news that were previously conflated:

- **`problems`** — wrong and fixable. This is what the red count is.
- **`caveats`** — what cannot be checked from here. Verification lives in Resend
  and DNS is outside this application.

That split matters. A red count an operator can do nothing about teaches people
to ignore red counts, so a correctly configured deployment shows **zero**
problems and one caveat.

It also refuses to call the onboarding domain "sending". That is the trap worth
naming: it passes every configured-ness check and fails 100% of customer-facing
sends.

## `/admin/email`

**Read** is available to any admin — diagnosing a mail problem is the ordinary
case, and a customer saying "I never got the reset link" needs it. **Sending**
is superadmin-only, because a message that reaches a stranger is not a read-only
act.

### Send a test

Sends the password-reset template to an address you type. Two deliberate choices:

- **It sends the reset template, not a "test" template.** The reset email has the
  most that can go wrong — an absolute link, your branded sender, an expiry claim,
  a preheader — so if it arrives, the other two will too. A test template would
  prove less.
- **There is no default recipient.** Sending to yourself is the one case the
  onboarding domain permits, so a self-send would pass while every customer-facing
  send failed. That is the bug you would ship.

The link in the console email is inert. A tool that minted live reset tokens for
an arbitrary address would be an account-takeover endpoint behind a login.

### The self-test escape hatch

While still on the onboarding domain, everything refuses to send — which is
correct, and makes setup untestable. So `EMAIL_SELF_TEST_TO` names **one** address
you control, and the console's test send is permitted to that address only.

The rule is enforced in `sendEmail`, not in the route that calls it, because a
route handler is one refactor away from passing the wrong flag:

> No customer-facing message ever leaves through Resend's shared onboarding
> domain.

A customer's password reset is refused rather than attempted, even when the
recipient happens to be the API key's owner — because the rule is about the
*kind*, and a customer-facing kind pointed at the owner today becomes a
customer-facing send the moment the recipient changes.

### The delivery log

Every attempt, with the reason it failed, and the **exact text as composed**.
Re-rendering would use current data — a rescored site, a consumed reset token —
so "send it again" would send something different from what was originally sent.
For a support tool that quotes a customer what they received, that is worse than
useless.

Each row can be closed by hand: copy the body, paste it into your own mail
client, send it, then mark it. That endpoint does **not** send anything — it
records that a human did. A "send manually" button that secretly used the same
broken provider would report success while nothing left, which is precisely the
bug the table exists to expose.

## The templates were rebuilt

They were written during the dark era and still carried `#0b0d12` backgrounds
while the product is bright and white. That is not cosmetic: the inbox is where
a customer meets the brand first, and an email that looks like a different
product than the site it came from reads as phishing to anyone paying attention.

All three now share one frame (`src/lib/email/template.ts`) — inline CSS only,
because mail clients strip `<style>` and ignore `class`, so a stylesheet-based
email renders correctly in exactly the client its author tested in. The palette
is the same one `globals.css` uses.

Behaviour the original tests pinned was **restored, not weakened**: findings
sorted worst-first, at most five with "Plus N more", the "a score is not a
promise" limitation stated with its backlinks caveat, and — held as a hard line —
no opt-out link on a report someone explicitly asked for.

The upgrade-request template no longer tells the operator to open a terminal when
there is a button in front of them. It leads with `/admin/requests`.

## One leak, closed

`/api/leads` returned the provider's failure reason to the public scan form, so
a stranger submitting a free scan saw *"Email is not configured on this
deployment"* — a free map of how the deployment is misconfigured. The response
now carries a boolean and one safe sentence; the reason is in `/admin/email`.

## Your setup, in order

You already have a working `RESEND_API_KEY` in `.env.local`. From here:

1. **Today, before any domain exists.** Set `EMAIL_FROM` to
   `onboarding@resend.dev` and `EMAIL_SELF_TEST_TO` to your own address. Both are
   in your `.env.local` now. `/admin/email` → *Send a test* proves the key, the
   templates and the console end to end, and the test email arrives.
2. **When you buy the domain.** Add it under Resend → Domains, publish the SPF
   and DKIM records it gives you, and set `NEXT_PUBLIC_SITE_URL` to the real
   origin — the reset link must match the origin customers sign in on.
3. **Then** set `EMAIL_FROM` to that domain and delete `EMAIL_SELF_TEST_TO`.
   `/admin/email` will stop reporting problems, and all three blocked features
   start working with nothing else deployed.

## Verified

| | |
| --- | --- |
| Tests | **628** passing (42 in the email suite, 24 new) |
| Typecheck / build | clean |
| Real send via the onboarding domain | accepted by Resend, `01a1081d-882e-75c2-855c-c8d0980daa36` |
| Customer reset while on the onboarding domain | **refused**, recorded with the reason, `email_failed` event |
| Self-test to a non-allow-listed address | 400, with the allow-list named |
| Self-test with a near-miss address (`owner@example.co`, prefix, suffix) | refused |
| Self-test with pasted whitespace / different case | accepted |
| Manual closure | `failed` → `sent by hand`, count moved 0 → 1 |
| Public `/api/leads` response | boolean + safe sentence; no env var names |
| Readiness on a correct config | `sending: true`, **0 problems**, 1 caveat |
| Overflow at 800px | none |

## Still not done

- **`NEXT_PUBLIC_SITE_URL` and `BETTER_AUTH_URL` are not cross-checked.** They
  are separate variables with separate jobs — canonical URLs and the links
  inside every email, versus cookie origin and Better Auth's own redirects. When
  they disagree, a password reset triggered on localhost emails a link to
  production, which is a different database with different accounts. `.env.example`
  and the operator commands section both say so, but nothing in code refuses to
  run when they disagree. That is a real gap, not a documentation fix.
- **Sending a password reset manually means copying a link that may have
  expired.** Tokens last an hour. A stored delivery from yesterday is a dead
  link, and the operator's only fix is to ask the customer to request again,
  which creates a second row. Minting a fresh token on demand would need
  Better Auth's token internals, which is a coupling worth more than the feature.
- **No bounce or complaint handling.** Resend reports delivery events; nothing
  consumes them. A hard bounce is invisible here.
- **No unsubscribe footer that actually unsubscribes.** The scan report is
  transactional and deliberately has no opt-out, which is correct. The moment a
  genuinely marketing email exists it needs a real preference centre, not a link
  that goes nowhere.
- **The delivery log is unbounded.** 200 rows shown, no retention job, no
  pagination. At pilot volume that is fine and at real volume it is not.

---

# Part 12 — the crawl was silently broken

## What it looked like

Every site crawled since 4 October returned **0 pages, score 92, one HIGH
finding** — including sites that had crawled perfectly the day before. 92 looked
like a hardcoded fallback, and the same number on unrelated sites is what made it
look like one.

It was not a hardcode. `pagesFailed: 1` produced exactly one HIGH finding
(`sitemap.missing`, weight 5) against a penalty budget of 60, because there were
no pages to scale the budget with:

```
100 − (5 ÷ 60) × 100 = 91.67 → 92
```

Every broken crawl had **identical input**, so every one produced an identical
score. A constant is what a constant input produces.

## The actual bug

The SSRF hardening replaced `fetch` with a pinned transport: DNS is resolved,
every address is checked to be publicly routable, and the socket is forced to
dial the validated address via Node's `lookup` hook. That closes the DNS
rebinding window, where a hostname resolves to a public IP during validation and
an internal one at connect time.

Node's `lookup` hook has **two signatures**, and picks between them from the
`options` argument it passes:

| `options.all` | Expected callback |
| --- | --- |
| falsy | `callback(err, address, family)` |
| `true` | `callback(err, [{ address, family }])` |

`pinnedLookup` ignored `options` and always used the first form. Since Node 20,
`net.connect` defaults `autoSelectFamily` to true and therefore calls the hook
with `all: true` for Happy Eyeballs. Node read the returned string as the array,
took `addresses[0].address`, found `undefined`, and every request died with:

```
ERR_INVALID_IP_ADDRESS: undefined
```

which the transport reported as `FETCH_FAILED` — **"That page could not be
reached."**

## Why it was so hard to see

- It presented as the target site being unreachable, which is indistinguishable
  from the site being down. Both redirect-following sites and a plain static site
  failed identically.
- Sites crawled on 1–2 October worked. The trigger was Node's behaviour change,
  not a code edit — so "it worked yesterday" was true and useless.
- No test covered the `lookup` contract. The suite pinned what the transport
  *refuses* (loopback, private ranges, rebinding) and never that it can
  successfully dial, so a total failure was invisible to CI.
- The one HIGH finding was `sitemap.missing`, which is itself a symptom of a
  failed fetch. A crawler that cannot fetch reports that the site has no sitemap.

The fix branches on `options.all`, and still returns only the validated address
in both forms — handing Node a list we had not checked would reopen the very hole
the pinning exists to close.

## The lesson worth keeping

**A guard that cannot be exercised as a success path is not tested.** This suite
proved the transport refuses bad input very thoroughly and never proved it works.
Five tests now pin the `lookup` contract in both directions, and they were
confirmed to fail with the fix reverted.

## Also in this part: the brand

`Techia SEO` is now **`teChia SEO`**, from `BRAND` in `src/lib/brand.ts` — one
constant, so the rename was one edit rather than a grep across the app.

Deliberately **not** renamed:

- `techiadigital.com` and `techiacourses@gmail.com` — real domains and addresses.
  Changing the string would not change the domain, only break the link.
- Test fixtures that represent *other* websites (`Techiadigital` as crawled page
  content, `www.TechiaDigital.com` as a URL-normalisation case).
- `docs/PRIVACY.md` and `docs/TERMS.md`, which name the **legal entity** rather
  than the product. If that entity is wrong, it needs a human and a solicitor —
  silently restyling a legal name would be worse than leaving it visibly stale.

`CRAWLER_USER_AGENT` is still `OC-SEO-Audit/0.1`. It never carried the old brand,
and changing it would alter what site owners see in their logs and any allowlist
they have built around it. Worth changing deliberately, not as a side effect of
a rename.

## Verified

| | |
| --- | --- |
| Tests | **633** passing (+5 for the `lookup` contract) |
| Typecheck / build | clean |
| Regression tests fail without the fix | confirmed by reverting it |
| Crawl before | 0 pages, 1 failed, score 92, phantom `sitemap.missing` |
| Crawl after, same site | 5 pages, 0 failed, 24 real issues, score 69 |
| Through the real API (`POST /api/audits`) | 201, 5 crawled, 0 failed, score 69 |
| Brand | `teChia SEO` in `<title>`, wordmark, dashboard, footer; 0 occurrences of the old name in rendered output |
