// Pure display formatting. Operates on plain LineResult data (no squiggle deps),
// so it is trivially unit-testable.
import type { LineResult } from "./types";

// 3 significant figures, trailing zeros trimmed: 990, 12.3, 4.85, 1.1, 0.012.
function sig(x: number): string {
  if (x >= 100) return String(Math.round(x));
  if (x >= 1) {
    const decimals = x >= 10 ? 1 : 2;
    return String(parseFloat(x.toFixed(decimals)));
  }
  return String(parseFloat(x.toPrecision(2)));
}

/** Compact number: 990, 1.1K, 3.4M, 2.1B, -450, 0.012. */
export function compactNumber(n: number): string {
  if (!isFinite(n)) return n > 0 ? "∞" : n < 0 ? "-∞" : "NaN";
  if (n === 0) return "0";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [value, suffix] of units) {
    if (abs >= value) return sign + sig(abs / value) + suffix;
  }
  return sign + sig(abs);
}

/** The text portion of a result (sparkline is rendered separately). */
export function formatResult(r: LineResult): string {
  switch (r.kind) {
    case "number":
      return compactNumber(r.value);
    case "dist":
      return `${compactNumber(r.mean)} (${compactNumber(r.p5)}–${compactNumber(r.p95)})`;
    case "bool":
      return r.value ? "true" : "false";
    case "string":
      return JSON.stringify(r.value);
    case "other":
      return r.text;
    case "error":
      return "⚠ " + r.message;
    case "empty":
    default:
      return "";
  }
}
