// The evaluation core: classify note lines, assemble one squiggle program, run
// it, and extract a per-line result — with a demote-and-retry loop so one broken
// formula doesn't blank out the rest of the note. Pure of any worker/DOM glue,
// so it runs in node and is directly testable.
import { run, defaultEnvironment, type Env, type SqValue, type SqDict } from "@quri/squiggle-lang";
import { assembleProgram, classifyLines, looksLikeMath } from "./program";
import type { LineResult } from "./types";

// Fewer samples while typing keeps each run well under the debounce window.
const DEFAULT_ENV: Env = { ...defaultEnvironment, sampleCount: 500 };
const MAX_RETRIES = 5;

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
  env: Env = DEFAULT_ENV
): Promise<(LineResult | null)[]> {
  const lines = classifyLines(text);
  const excluded = new Set<number>();
  const errorLines = new Map<number, string>();
  let bindings: SqDict | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const code = assembleProgram(lines, excluded);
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

  return lines.map((line) => {
    if (errorLines.has(line.index)) {
      return { kind: "error", message: errorLines.get(line.index)! };
    }
    if (line.kind === "prose" || excluded.has(line.index) || !bindings || !line.bindingKey) {
      return null;
    }
    const value = bindings.get(line.bindingKey);
    return value ? extract(value, env) : null;
  });
}
