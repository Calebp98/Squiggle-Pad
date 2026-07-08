// The evaluation core: classify note lines, assemble one squiggle program, run
// it, and extract a per-line result — with a demote-and-retry loop so one broken
// formula doesn't blank out the rest of the note. Pure of any worker/DOM glue,
// so it runs in node and is directly testable.
import {
  run,
  defaultEnvironment,
  type Env,
  type SqValue,
  type SqDict,
  type SqDistribution,
} from "@quri/squiggle-lang";
import { stripAnnotations } from "./annotations";
import { assembleProgram, classifyLines, findInlineExprs, looksLikeMath } from "./program";
import type { DistSummary, InlineResult, LineResult, VarDef } from "./types";
import { formatUnit, type Unit } from "./units";
import { inferLineUnit } from "./unitinfer";

// Fewer samples while typing keeps each run well under the debounce window.
// xyPointLength controls the resolution of the PDF curve shown in the right bar.
const DEFAULT_ENV: Env = { ...defaultEnvironment, sampleCount: 500, xyPointLength: 100 };
const MAX_RETRIES = 5;

export interface EvalOutput {
  results: (LineResult | null)[];
  distributions: DistSummary[];
  varDefs: VarDef[];
  inlineResults: InlineResult[];
}

function distShape(d: SqDistribution, env: Env): { xs: number[]; ys: number[] } {
  const ps = d.pointSet(env);
  if (!ps.ok) return { xs: [], ys: [] };
  const cont = ps.value.asShape().continuous;
  return { xs: cont.map((p) => p.x), ys: cont.map((p) => p.y) };
}

function distSummary(name: string, d: SqDistribution, env: Env): DistSummary {
  const p5 = d.inv(env, 0.05);
  const p95 = d.inv(env, 0.95);
  const { xs, ys } = distShape(d, env);
  return {
    name,
    mean: d.mean(env),
    p5: p5.ok ? p5.value : NaN,
    p95: p95.ok ? p95.value : NaN,
    xs,
    ys,
  };
}

// Distribution constructors squiggle exposes by name.
const DIST_CONSTRUCTORS = new Set([
  "normal", "lognormal", "uniform", "beta", "gamma", "exponential", "cauchy",
  "logistic", "triangular", "poisson", "bernoulli", "binomial", "pareto",
  "mixture", "mx", "dirichlet",
]);

// Best-effort distribution family from the source expression. At runtime every
// dist is a sample set, so the useful "kind" is what the author wrote: a named
// constructor, a `lo to hi` range (lognormal for positive bounds, else normal),
// or a derived sample set.
function distFamily(lineText: string, p5: number): string {
  const eq = lineText.indexOf("=");
  const rhs = (eq >= 0 ? lineText.slice(eq + 1) : lineText).replace(/\/\/.*$/, "").trim();
  const call = rhs.match(/^([A-Za-z][A-Za-z0-9]*)\s*\(/);
  if (call && DIST_CONSTRUCTORS.has(call[1])) return call[1];
  if (/\bto\b/.test(rhs)) return p5 > 0 ? "lognormal" : "normal";
  return "sample set";
}

function extract(value: SqValue, env: Env): LineResult {
  switch (value.tag) {
    case "Number":
      return { kind: "number", value: value.value };
    case "Dist": {
      const d = value.value;
      const p5 = d.inv(env, 0.05);
      const p95 = d.inv(env, 0.95);
      const spark = d.toSparkline(env);
      return {
        kind: "dist",
        mean: d.mean(env),
        p5: p5.ok ? p5.value : NaN,
        p95: p95.ok ? p95.value : NaN,
        sparkline: spark.ok ? spark.value : "",
      };
    }
    case "Bool":
      return { kind: "bool", value: value.value };
    case "String":
      return { kind: "string", value: value.value };
    case "Void":
      return { kind: "empty" };
    default: {
      const text = value.toString();
      return { kind: "other", text: text.length > 80 ? text.slice(0, 79) + "…" : text };
    }
  }
}

type LocatedError = {
  toString(): string;
  location?: () => { start: { line: number } } | undefined;
  getFrameArray?: () => { location?: () => { start: { line: number } } | undefined }[];
};

// Map an error to a 0-based note line index (or null if it can't be localized).
function errorLineIndex(err: LocatedError): number | null {
  const loc = err.location?.();
  if (loc) return loc.start.line - 1;
  for (const f of err.getFrameArray?.() ?? []) {
    const fl = f.location?.();
    if (fl) return fl.start.line - 1;
  }
  return null;
}

function firstLineOf(message: string): string {
  const line = message.split("\n")[0].trim();
  return line.length > 120 ? line.slice(0, 119) + "…" : line;
}

export async function evaluate(
  text: string,
  env: Env = DEFAULT_ENV,
  showUnits = true
): Promise<EvalOutput> {
  // Strip our `:unit` annotations before anything squiggle touches. For notes
  // without annotations this is a no-op, so behaviour is unchanged.
  const annotations = text.split("\n").map(stripAnnotations);
  const cleanText = annotations.map((a) => a.clean).join("\n");

  const lines = classifyLines(cleanText);

  // Inline `=expr` spans inside prose lines, evaluated in note context.
  const inlineExprs = new Map<number, string[]>();
  for (const line of lines) {
    if (line.kind !== "prose") continue;
    const found = findInlineExprs(line.text);
    if (found.length) inlineExprs.set(line.index, found.map((f) => f.expr));
  }

  const excluded = new Set<number>();
  const errorLines = new Map<number, string>();
  let bindings: SqDict | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const code = assembleProgram(lines, excluded, inlineExprs);
    if (code.trim() === "") break;
    const output = await run(code, { environment: env });

    if (output.result.ok) {
      bindings = output.result.value.bindings;
      break;
    }

    const err = output.result.value.errors?.[0] as LocatedError | undefined;
    const idx = err ? errorLineIndex(err) : null;
    if (idx === null || idx < 0 || idx >= lines.length || excluded.has(idx)) break;
    excluded.add(idx);
    if (err && looksLikeMath(lines[idx].text)) {
      errorLines.set(idx, firstLineOf(err.toString()));
    }
  }

  const results: (LineResult | null)[] = [];
  const varDefs: VarDef[] = [];
  const unitEnv = new Map<string, Unit>();
  for (const line of lines) {
    if (errorLines.has(line.index)) {
      results.push({ kind: "error", message: errorLines.get(line.index)! });
      continue;
    }
    if (line.kind === "prose" || excluded.has(line.index) || !bindings || !line.bindingKey) {
      results.push(null);
      continue;
    }
    // Statement lines read their per-line snapshot (`_v{i}`) so a reassigned
    // variable shows its value *at this line*; bare expressions use `_l{i}`.
    const value =
      line.kind === "statement"
        ? bindings.get(`_v${line.index}`) ?? bindings.get(line.bindingKey)
        : bindings.get(line.bindingKey);
    if (!value) {
      results.push(null);
      continue;
    }
    const res = extract(value, env);
    if (res.kind === "dist") res.distType = distFamily(line.text, res.p5);

    // Unit inference for this line, using units defined on earlier lines.
    if (showUnits) {
      const anno = annotations[line.index];
      const u = inferLineUnit({
        clean: anno.clean,
        isStatement: line.kind === "statement",
        literals: anno.literals,
        declaredUnit: anno.declaredUnit,
        env: unitEnv,
      });
      if (line.kind === "statement") unitEnv.set(line.bindingKey, u.unit);
      if (res.kind === "number" || res.kind === "dist") {
        const unitText = formatUnit(u.unit);
        if (u.conflict) res.unit = { text: unitText, declared: u.declared, conflict: u.conflict };
        else if (unitText) res.unit = { text: unitText, declared: u.declared };
      }
    }

    results.push(res);
    if (line.kind === "statement") {
      const dist = value.tag === "Dist" ? distSummary(line.bindingKey, value.value, env) : undefined;
      varDefs.push({ name: line.bindingKey, line: line.index, value: res, dist });
    }
  }

  // Right-bar entries: the final value per named variable that is a distribution.
  const finalByName = new Map<string, VarDef>();
  for (const vd of varDefs) finalByName.set(vd.name, vd);
  const distributions = [...finalByName.values()]
    .filter((vd) => vd.dist)
    .map((vd) => vd.dist!);

  // Inline `=expr` results, read from their synthetic `_e{line}_{k}` bindings.
  const inlineResults: InlineResult[] = [];
  if (bindings) {
    for (const [line, exprs] of inlineExprs) {
      if (excluded.has(line)) continue;
      exprs.forEach((_, index) => {
        const v = bindings!.get(`_e${line}_${index}`);
        if (v) inlineResults.push({ line, index, result: extract(v, env) });
      });
    }
  }

  return { results, distributions, varDefs, inlineResults };
}
