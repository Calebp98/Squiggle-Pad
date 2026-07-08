// Shared types that cross the worker boundary. Must be plain, structured-cloneable data.

export type LineResult =
  | { kind: "empty" }
  | { kind: "number"; value: number }
  | { kind: "dist"; mean: number; p5: number; p95: number; sparkline: string }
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

export interface EvalRequest {
  generation: number;
  text: string;
}

export interface EvalResponse {
  generation: number;
  // One entry per note line, aligned by index. `null` means nothing to show.
  results: (LineResult | null)[];
  // Named distributions defined in the note, in document order.
  distributions: DistSummary[];
}
