// Shared types that cross the worker boundary. Must be plain, structured-cloneable data.

// An inferred or declared unit for display next to a value.
export interface UnitInfo {
  text: string; // formatted unit, e.g. "$/day"
  declared: boolean; // true if explicitly annotated, false if inferred
  conflict?: string; // set when a dimensional conflict was detected
}

export type LineResult =
  | { kind: "empty" }
  | { kind: "number"; value: number; unit?: UnitInfo }
  | { kind: "dist"; mean: number; p5: number; p95: number; sparkline: string; distType?: string; unit?: UnitInfo }
  | { kind: "bool"; value: boolean }
  | { kind: "string"; value: string }
  | { kind: "other"; text: string }
  | { kind: "error"; message: string };

// A named distribution surfaced in the right-hand bar: summary stats plus a
// downsampled continuous PDF (xs/ys) for drawing a small chart.
export interface DistSummary {
  name: string;
  mean: number;
  p5: number;
  p95: number;
  xs: number[];
  ys: number[];
}

// One assignment of a variable at a specific line — its value *at that point*
// in the note (variables can be reassigned further down).
export interface VarDef {
  name: string;
  line: number; // 0-based line index of the definition
  value: LineResult;
  dist?: DistSummary; // present when the value is a distribution
}

export interface EvalRequest {
  generation: number;
  text: string;
  showUnits: boolean;
}

// The value of an inline `=expr` embedded in a prose line.
export interface InlineResult {
  line: number; // 0-based line index
  index: number; // k-th inline expression on that line
  result: LineResult;
}

export interface EvalResponse {
  generation: number;
  // One entry per note line, aligned by index. `null` means nothing to show.
  results: (LineResult | null)[];
  // Named distributions (final value per name) for the right-hand bar.
  distributions: DistSummary[];
  // Every variable assignment, in document order — powers the hover popups.
  varDefs: VarDef[];
  // Values of inline `=expr` spans embedded in prose.
  inlineResults: InlineResult[];
}
