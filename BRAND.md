# Brand

Everything a designer, a developer or a contractor needs to keep this looking
like the same product.

## Name

**Techia SEO.**

Chosen over `tC-SEO` for a practical reason: the abbreviation is hard to say
out loud and hard to spell when heard, which makes word-of-mouth and phone
recommendations harder than they need to be. "Techia SEO" also keeps the word
`SEO` in the name, which is the term the product wants to be found for. A cute
name that drops `SEO` gives that up.

The company, **Techia Digital Solutions**, appears as a maker credit in the footer
and as the contracting entity in the legal pages. It is deliberately *not* part of
the product name: an agency selling this to its clients wants the product name,
not its vendor's name.

Always the full name, never shortened to "Techia Digital". The shorter form shipped
first by accident; the footer credit is not a place to be casual about who is
contracting.

Both live in `src/lib/brand.ts` — that file is the single source of truth.
Change the name there, not in the components.

## Positioning

> **Know what to fix first.**

The long version: most SEO tools hand you a list of problems and leave you to
work out which ones matter. This one reads your Search Console alongside the
crawl and ranks every issue by the clicks it should recover, divided by the
hours to fix. The first item on the list is the one to do today.

Lead with the prioritisation, not the audit. The audit is the commodity part;
ranking by value per hour is the reason to pay.

## What we deliberately do not claim

Three limits are stated on the site, not buried:

- **No ranking guarantee.** Every finding is verifiable from a page source or a
  Search Console export. That is a real ceiling, and it is written into the
  terms as well as the marketing, because a tool that implied guaranteed
  rankings would be promising something it cannot deliver.
- **No backlink index.** Google has never exposed a Links API, and the
  commercial databases cost $99–199/month precisely because they crawl the web
  themselves. We would rather say so than imply otherwise.
- **No keyword volume data.** Null means unknown. We never invent a number.

An SEO tool that overstates what it knows is a worse product than a smaller one
that does not, and for an agency it is a liability on a client call.

## Logo

The mark is three audit bars of increasing height on a rounded plate. Bars read
as site structure without needing a magnifying glass, and the ascending shape is
the argument the product makes: findings ordered by value.

Defined once, inline, in `src/components/logo.tsx`:

```tsx
<Logo />              // mark + wordmark, links to /
<Logo href={null} />  // mark + wordmark, no link
<LogoMark />          // mark alone, for tight spaces
```

It is inline SVG rather than a file so it inherits `currentColor`, costs no
extra request, and stays sharp at any size without a retina asset. Favicon and
social card carry the same geometry.

### Palette

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b0d12` | Page |
| `--surface` | `#141821` | Cards, header |
| `--surface-2` | `#1b202b` | Hover, inset |
| `--border` | `#262d3a` | All borders |
| `--text` | `#e7eaf0` | Body |
| `--muted` | `#8b95a8` | Secondary, and the marketing pages' lede |
| `--accent` | `#5b8cff` | Primary action, links, active state |

Severity colours (`--critical`, `--high`, `--medium`, `--low`, `--good`) are
tuned for a dark background and are **not** decoration: they carry audit
severity, so they are deliberately distinguishable from each other and are
always paired with a text label, never colour alone.

### Voice

Short sentences. Concrete nouns. No "revolutionise", "unleash", "game-changing",
"seamlessly", or "effortlessly".

- Say what it does: *"ranks fixes by traffic recovered per hour"*, not *"intelligently
  prioritises optimisation opportunities"*.
- Admit the ceiling. The client-data section on the landing page is the most
  persuasive copy on the site precisely because it is the most candid.
- British English, and **pounds**, because the pricing is in pounds.

## Files

| Path | What it is |
| --- | --- |
| `src/lib/brand.ts` | Name, tagline, URLs, nav. Edit here first. |
| `src/components/logo.tsx` | Logo and mark |
| `src/app/icon.svg` | Favicon |
| `src/app/(marketing)/opengraph-image.tsx` | Social card, generated at build |
| `src/lib/pricing.ts` | Plans, limits, and the enforcement checks |
| `src/app/globals.css` | Tokens and every component class |

`NEXT_PUBLIC_SITE_URL` should be set to the real domain. It drives `metadataBase`,
canonical URLs, `robots.txt` and `sitemap.xml`. Until then it falls back to the
Vercel deployment slug, which is a project identifier rather than part of the
brand.
