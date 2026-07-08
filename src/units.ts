// Dimensional units as a map from base-unit name to integer exponent, e.g.
// "$/day" -> { $: 1, day: -1 }. Dimensionless is the empty map.
export type Unit = Record<string, number>;

export const DIMENSIONLESS: Unit = {};

function normalize(u: Unit): Unit {
  const out: Unit = {};
  for (const [k, v] of Object.entries(u)) if (v !== 0) out[k] = v;
  return out;
}

export function isDimensionless(u: Unit): boolean {
  return Object.keys(u).length === 0;
}

export function mul(a: Unit, b: Unit): Unit {
  const out: Unit = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return normalize(out);
}

export function div(a: Unit, b: Unit): Unit {
  const out: Unit = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) - v;
  return normalize(out);
}

export function pow(a: Unit, n: number): Unit {
  const out: Unit = {};
  for (const [k, v] of Object.entries(a)) out[k] = v * n;
  return normalize(out);
}

export function equal(a: Unit, b: Unit): boolean {
  const an = normalize(a);
  const bn = normalize(b);
  const keys = new Set([...Object.keys(an), ...Object.keys(bn)]);
  for (const k of keys) if ((an[k] ?? 0) !== (bn[k] ?? 0)) return false;
  return true;
}

// Parse a unit expression like "$", "day", "$/day", "kg*m/s^2".
export function parseUnit(s: string): Unit {
  const u: Unit = {};
  const re = /([*/·]?)\s*([A-Za-z$%][A-Za-z0-9$%_]*)(?:\^(-?\d+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const sign = m[1] === "/" ? -1 : 1;
    const exp = m[3] ? parseInt(m[3], 10) : 1;
    u[m[2]] = (u[m[2]] ?? 0) + sign * exp;
  }
  return normalize(u);
}

function term(name: string, exp: number): string {
  return exp === 1 ? name : `${name}^${exp}`;
}

// Render a unit like "$/day", "kg·m/s^2", or "" for dimensionless.
export function formatUnit(u: Unit): string {
  const n = normalize(u);
  const names = Object.keys(n).sort();
  const num = names.filter((k) => n[k] > 0);
  const den = names.filter((k) => n[k] < 0);
  if (!num.length && !den.length) return "";

  const numStr = num.length ? num.map((k) => term(k, n[k])).join("·") : "1";
  if (!den.length) return numStr;
  const denStr = den.map((k) => term(k, -n[k])).join("·");
  return den.length > 1 ? `${numStr}/(${denStr})` : `${numStr}/${denStr}`;
}
