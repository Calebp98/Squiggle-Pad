import { describe, expect, it } from "vitest";
import { exportWithResults, hasResults, stripResults } from "./markdownexport";
import type { LineResult } from "./types";

const dist: LineResult = {
  kind: "dist",
  mean: 1100,
  p5: 990,
  p95: 1300,
  sparkline: "▂▅▇",
  distType: "lognormal",
};

describe("exportWithResults", () => {
  it("appends a marker to computed lines and leaves prose/empty alone", () => {
    const text = "# Budget\nflights = 400 to 600\nSome prose\nhotel = 480";
    const results: (LineResult | null)[] = [
      null,
      dist,
      null,
      { kind: "number", value: 480 },
    ];
    expect(exportWithResults(text, results).split("\n")).toEqual([
      "# Budget",
      "flights = 400 to 600 {{= 1.1K (90% CI 990–1.3K, lognormal) }}",
      "Some prose",
      "hotel = 480 {{= 480 }}",
    ]);
  });

  it("omits the histogram/sparkline from distribution exports", () => {
    const out = exportWithResults("x = 400 to 600", [dist]);
    expect(out).not.toContain("▂▅▇");
    expect(out).toContain("90% CI");
  });
});

describe("stripResults", () => {
  it("removes markers and the whitespace before them", () => {
    expect(stripResults("hotel = 480 {{= 480 }}")).toBe("hotel = 480");
  });

  it("is the inverse of exporting (round-trips to the original text)", () => {
    const text = "flights = 400 to 600\nSome prose\nhotel = 480";
    const results: (LineResult | null)[] = [dist, null, { kind: "number", value: 480 }];
    expect(stripResults(exportWithResults(text, results))).toBe(text);
  });
});

describe("hasResults", () => {
  it("detects marker presence", () => {
    expect(hasResults("x = 1 {{= 1 }}")).toBe(true);
    expect(hasResults("x = 1")).toBe(false);
  });
});
