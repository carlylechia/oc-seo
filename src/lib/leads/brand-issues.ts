/**
 * Format a rule's `detail` into readable evidence lines.
 *
 * Issue detail is JSONB written by the rules, with an open shape — so it is
 * parsed defensively rather than trusted. A rule that adds a new key should not
 * be able to crash a report page.
 *
 * Kept here rather than inline in the page so the same formatting can be reused
 * by the email template and the workspace without drifting.
 */

const LABELS: Record<string, string> = {
  actual: "Found",
  expected: "Should be",
  selector: "Element",
  count: "Count",
};

/** Truncate a value so a pathological page title cannot break a layout. */
function clip(value: unknown, max = 140): string {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function brandIssues(detail: unknown): string[] {
  if (typeof detail !== "object" || detail === null) return [];

  const record = detail as Record<string, unknown>;
  const lines: string[] = [];

  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined) continue;

    const label = LABELS[key];
    if (label === undefined) {
      // Unknown key: still show it, but generically. Losing evidence silently is
      // worse than an unlabelled line.
      lines.push(`${key}: ${clip(value)}`);
      continue;
    }

    if (typeof value === "number" || typeof value === "boolean") {
      lines.push(`${label}: ${value}`);
    } else if (typeof value === "string") {
      if (value.trim().length === 0) continue;
      lines.push(`${label}: ${clip(value)}`);
    }
  }

  return lines;
}
