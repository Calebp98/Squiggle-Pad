// Shared types that cross the worker boundary. Must be plain, structured-cloneable data.

export type LineResult =
  | { kind: "empty" }
  | { kind: "number"; value: number }
  | { kind: "dist"; mean: number; p5: number; p95: number; sparkline: string }
  | { kind: "bool"; value: boolean }
  | { kind: "string"; value: string }
  | { kind: "other"; text: string }
  | { kind: "error"; message: string };

export interface EvalRequest {
  generation: number;
  text: string;
}

export interface EvalResponse {
  generation: number;
  // One entry per note line, aligned by index. `null` means nothing to show.
  results: (LineResult | null)[];
}
