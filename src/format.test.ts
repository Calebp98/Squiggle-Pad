import { describe, expect, it } from "vitest";
import { compactNumber, formatResult } from "./format";

describe("compactNumber", () => {
  it("formats plain and compact magnitudes", () => {
    expect(compactNumber(0)).toBe("0");
    expect(compactNumber(990)).toBe("990");
    expect(compactNumber(12.34)).toBe("12.3");
    expect(compactNumber(4.851)).toBe("4.85");
    expect(compactNumber(1100)).toBe("1.1K");
    expect(compactNumber(3_400_000)).toBe("3.4M");
    expect(compactNumber(2_100_000_000)).toBe("2.1B");
  });

  it("handles negatives and small values", () => {
    expect(compactNumber(-450)).toBe("-450");
    expect(compactNumber(0.012)).toBe("0.012");
  });
});

describe("formatResult", () => {
  it("formats each result kind", () => {
    expect(formatResult({ kind: "number", value: 1100 })).toBe("1.1K");
    expect(
      formatResult({ kind: "dist", mean: 1100, p5: 990, p95: 1300, sparkline: "▂▅▇" })
    ).toBe("1.1K (990–1.3K)");
    expect(formatResult({ kind: "bool", value: true })).toBe("true");
    expect(formatResult({ kind: "error", message: "bad" })).toBe("⚠ bad");
    expect(formatResult({ kind: "empty" })).toBe("");
  });
});
