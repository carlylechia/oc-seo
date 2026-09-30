# OC SEO

Automated technical SEO auditing. Point it at any website; it crawls the pages,
checks them against the on-page and technical factors that affect search
visibility, and returns a prioritised list of what to fix — with the evidence
for each finding.

Built to be run against our own site first (`techiadigital.com`), then sold.

## What it does and does not do

**Does:** technical and on-page auditing — titles, meta descriptions,
canonicals, headings, indexability, structured data, social preview tags,
thin content, broken internal links, robots.txt and sitemap health, image
accessibility and layout-shift risk.

**Does not:** promise rankings. Ranking depends on content quality,
competition and links, none of which we can verify from page source. The tool
covers roughly the 80% of SEO that is automatable; the remaining 20% is where
we sell as an agency.

## Stack

Next.js 16 (App Router) · TypeScript · Prisma · PostgreSQL · Zod · Vitest ·
plain CSS.

## Setup

```bash
npm install
cp .env.example .env      # adjust DATABASE_URL if needed
npm run db:push           # create tables
npm run dev
```

Then open http://localhost:3000.

### Database

Postgres must be running and reachable as the role named in `DATABASE_URL`.
A Homebrew install has no `postgres` superuser — it uses your macOS username:

```
DATABASE_URL="postgresql://<your-username>@127.0.0.1:5432/oc_seo?schema=public"
```

## Usage

Web UI at `/`, or straight from the terminal:

```bash
npm run audit:cli -- https://techiadigital.com 25
```

The optional second argument caps how many pages to crawl (default 25).

## How it works

| File | Responsibility |
| --- | --- |
| `src/lib/audit/url.ts` | URL normalisation, robots-aware path filtering, archive detection |
| `src/lib/audit/extract.ts` | HTML → `PageFacts`. Pure, no I/O |
| `src/lib/audit/rules.ts` | The checks. Each is a pure function returning findings |
| `src/lib/audit/scoring.ts` | Findings → 0–100 score |
| `src/lib/audit/crawler.ts` | Network I/O, queue, robots.txt, sitemaps |
| `src/lib/audit/service.ts` | Persists a crawl as an immutable snapshot |
| `src/lib/audit/input.ts` | Zod validation + SSRF guards |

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

## Tests

```bash
npm test          # 46 tests
npm run typecheck
```

The suite covers URL normalisation, HTML extraction, every rule family,
scoring behaviour, robots.txt precedence and the SSRF guards.

## Known limitations

- Keyword volume and difficulty are not included. Google Keyword Planner needs
  an active Ads account; the paid alternatives start around $50. We do not
  invent these numbers — the `TargetKeyword` model leaves them null.
- Rank tracking and Search Console integration are not wired up yet.
- `og:image` dimensions are recommended but not measured.
- Sitemap following is capped at one level of index.

## Cost

Zero recurring infrastructure cost at pilot scale: local Postgres, and the audit
uses only first-party Google APIs (Search Console, PageSpeed Insights) once
connected. No paid data provider is required for anything currently built.