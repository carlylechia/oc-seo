import { z } from "zod";
import { QueryPerformanceSchema, type QueryPerformance } from "./opportunities";

/**
 * Search Console ingestion.
 *
 * The Search Analytics API needs OAuth against a verified property. Until that
 * is wired up, the same data can be exported from the GSC UI (Performance →
 * Export) or pasted from a CSV. Both paths land here, so the analysis layer
 * does not care where the numbers came from.
 *
 * This is the free substitute for a paid data provider: it is first-party,
 * unlimited, and authoritative for our own property.
 */

/** A row as Google returns it from the Search Analytics API. */
export const GscApiRowSchema = z.object({
  keys: z.array(z.string()),
  clicks: z.number().nonnegative(),
  impressions: z.number().nonnegative(),
  ctr: z.number().min(0).max(1),
  position: z.number().positive(),
});
export type GscApiRow = z.infer<typeof GscApiRowSchema>;

const GscApiRowsSchema = z.array(GscApiRowSchema);

/**
 * Convert a Search Analytics API response into our internal shape.
 *
 * `dimension` must have been requested as ["query", "page"], in that order —
 * the engine needs both to attribute performance to a URL. We assert the arity
 * rather than trusting it, because a wrong dimension set silently produces
 * nonsense rather than an error.
 */
export function normaliseGscRows(
  payload: unknown,
  fallbackOrigin: string,
): QueryPerformance[] {
  const rows = GscApiRowsSchema.parse(payload);

  const results: QueryPerformance[] = [];

  for (const row of rows) {
    if (row.keys.length !== 2) {
      throw new Error(
        "Expected Search Analytics rows with 2 keys (query, page). " +
          "Request dimensions as ['query', 'page'].",
      );
    }

    const [query, pagePath] = row.keys;
    if (!query || !pagePath) continue;

    const page = absoluteUrl(pagePath, fallbackOrigin);

    const parsed = QueryPerformanceSchema.safeParse({
      page,
      query,
      position: row.position,
      clicks: Math.round(row.clicks),
      impressions: Math.round(row.impressions),
      ctr: row.ctr,
    });

    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

function absoluteUrl(pathOrUrl: string, origin: string): string {
  try {
    // Already absolute.
    if (/^https?:\/\//i.test(pathOrUrl)) return new URL(pathOrUrl).toString();
    return new URL(pathOrUrl, origin).toString();
  } catch {
    // Unparseable page value: point at the origin rather than dropping the row.
    return origin;
  }
}

/**
 * Parse a CSV export from the Search Console UI.
 *
 * Handles quoted fields and commas inside them. Search Console exports UTF-8
 * with a BOM, which is stripped here because it otherwise corrupts the first
 * header name and every subsequent lookup misses.
 */
export function parseGscCsv(csv: string): string[][] {
  const clean = csv.replace(/^\uFEFF/, "").trim();
  const rows: string[][] = [];

  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];

    if (inQuotes) {
      if (char === '"') {
        // Escaped quote inside a quoted field.
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

/** Read a GSC export file (CSV or JSON) into rows. */
export function normaliseGscExport(
  raw: string,
  origin: string,
): QueryPerformance[] {
  const trimmed = raw.trim();

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    // Support both a bare API response and an already-extracted row array.
    if (Array.isArray(parsed)) {
      return normaliseGscRows(parsed, origin);
    }
    const withRows = parsed as { rows?: unknown };
    if (Array.isArray(withRows.rows)) return normaliseGscRows(withRows.rows, origin);
    throw new Error("Unrecognised JSON shape. Expected an array or { rows: [...] }.");
  }

  return normaliseGscCsvRows(trimmed, origin);
}

/** Map CSV rows into our shape, matching headers case-insensitively. */
function normaliseGscCsvRows(csv: string, origin: string): QueryPerformance[] {
  const table = parseGscCsv(csv);
  const header = table[0];
  if (!header) throw new Error("CSV is empty.");

  const column = {
    query: header.findIndex((cell) => cell.trim().toLowerCase() === "top query" || cell.trim().toLowerCase() === "query"),
    page: header.findIndex((cell) => cell.trim().toLowerCase() === "top page" || cell.trim().toLowerCase() === "page"),
    clicks: header.findIndex((cell) => cell.trim().toLowerCase() === "clicks"),
    impressions: header.findIndex((cell) => cell.trim().toLowerCase() === "impressions"),
    ctr: header.findIndex((cell) => cell.trim().toLowerCase() === "ctr"),
    position: header.findIndex((cell) => cell.trim().toLowerCase() === "position"),
  };

  for (const [name, index] of Object.entries(column)) {
    if (index === -1) {
      throw new Error(
        `CSV is missing a "${name}" column. Found headers: ${header.join(", ")}`,
      );
    }
  }

  // GSC exports CTR as a percentage string ("3.4%"). The "%" test must happen
  // BEFORE stripping it, or every percentage silently becomes 100x too large.
  const parseCtr = (value: string): number => {
    const trimmed = value.trim();
    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed)) return 0;
    return trimmed.includes("%") ? parsed / 100 : parsed;
  };

  const results: QueryPerformance[] = [];

  for (const cells of table.slice(1)) {
    const query = cells[column.query];
    const pagePath = cells[column.page];
    if (!query || !pagePath) continue;

    const position = Number.parseFloat(cells[column.position] ?? "");
    if (!Number.isFinite(position) || position <= 0) continue;

    const parsed = QueryPerformanceSchema.safeParse({
      page: absoluteUrl(pagePath, origin),
      query: query.trim(),
      position,
      clicks: Math.round(Number.parseFloat(cells[column.clicks] ?? "0") || 0),
      impressions: Math.round(Number.parseFloat(cells[column.impressions] ?? "0") || 0),
      ctr: parseCtr(cells[column.ctr] ?? "0"),
    });

    if (parsed.success) results.push(parsed.data);
  }

  return results;
}