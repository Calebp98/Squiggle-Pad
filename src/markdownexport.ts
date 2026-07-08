// Export a note as plain markdown with computed values inlined, so readers
// without the app still see the results. Each value is wrapped in a `{{= ... }}`
// marker: it renders readably when pasted elsewhere, and the editor strips these
// markers on input so pasting an exported note back in just recalculates.
import { compactNumber, formatResult } from "./format";
import type { LineResult } from "./types";

// Matches an inline result marker plus any whitespace immediately before it, so
// stripping restores the original line exactly. Values never contain `}`.
const MARKER_RE = /[ \t]*\{\{=[^}]*\}\}/g;

// Cheap test for whether some text contains any marker (used to decide whether
// a paste needs cleaning).
export function hasResults(text: string): boolean {
  return /\{\{=[^}]*\}\}/.test(text);
}

function exportText(r: LineResult): string | null {
  switch (r.kind) {
    case "number":
    case "bool":
    case "string":
    case "other":
      return formatResult(r);
    case "dist": {
      // Just the summary: mean, 90% CI, and the distribution kind — no histogram.
      const kind = r.distType ? `, ${r.distType}` : "";
      return `${compactNumber(r.mean)} (90% CI ${compactNumber(r.p5)}–${compactNumber(r.p95)}${kind})`;
    }
    default:
      return null; // empty / error -> no marker
  }
}

/** The note text with each computed line's value appended as a `{{= ... }}`. */
export function exportWithResults(text: string, results: (LineResult | null)[]): string {
  return text
    .split("\n")
    .map((line, i) => {
      const r = results[i];
      const val = r ? exportText(r) : null;
      return val ? `${line} {{= ${val} }}` : line;
    })
    .join("\n");
}

/** Remove all inline result markers, restoring the original note text. */
export function stripResults(text: string): string {
  return text.replace(MARKER_RE, "");
}
