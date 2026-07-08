import { describe, expect, it } from "vitest";
import { evaluate } from "./evaluate";

// Integration tests: exercise the full classify -> assemble -> run -> extract
// pipeline against the real squiggle-lang runtime.
describe("evaluate", () => {
  it("evaluates a mixed prose + formula note with variables flowing down", async () => {
    const note = [
      "# Trip budget",
      "flights = 400 to 600",
      "hotel = 120 * 4",
      "Some prose about the trip",
      "total = flights + hotel",
    ].join("\n");

    const { results } = await evaluate(note);
    expect(results[0]).toBeNull(); // header
    expect(results[1]?.kind).toBe("dist"); // flights
    expect(results[2]).toMatchObject({ kind: "number", value: 480 }); // hotel
    expect(results[3]).toBeNull(); // prose
    expect(results[4]?.kind).toBe("dist"); // total uses earlier vars
  });

  it("produces a sparkline and 90% interval for a distribution", async () => {
    const {
      results: [res],
    } = await evaluate("100 to 200");
    expect(res?.kind).toBe("dist");
    if (res?.kind === "dist") {
      expect(res.p5).toBeGreaterThan(50);
      expect(res.p95).toBeLessThan(300);
      expect(res.p5).toBeLessThan(res.p95);
      expect(res.sparkline.length).toBeGreaterThan(0);
    }
  });

  it("shows an error on a line that fails at runtime but keeps others live", async () => {
    // `missingVar` parses fine but is undefined -> runtime error on that line.
    const note = ["good = 10", "bad = missingVar + 1", "after = good * 2"].join("\n");
    const { results } = await evaluate(note);
    expect(results[0]).toMatchObject({ kind: "number", value: 10 });
    expect(results[1]?.kind).toBe("error");
    expect(results[2]).toMatchObject({ kind: "number", value: 20 });
  });

  it("cascades an error to downstream lines that depend on a broken line", async () => {
    const note = ["x = missingVar", "y = x + 1"].join("\n");
    const { results } = await evaluate(note);
    expect(results[0]?.kind).toBe("error");
    expect(results[1]?.kind).toBe("error"); // y references x, which never got defined
  });

  it("treats an unparseable line as prose (shows nothing), not an error", async () => {
    // A syntactically broken line can't be told apart from prose, so it stays
    // quiet rather than flagging an error mid-edit.
    const { results } = await evaluate("x = )(&");
    expect(results[0]).toBeNull();
  });

  it("returns nothing for a note with no squiggle", async () => {
    const { results, distributions } = await evaluate("Just some plain notes\nNothing to compute here");
    expect(results).toEqual([null, null]);
    expect(distributions).toEqual([]);
  });

  it("shows each line's value at that point when a variable is reassigned", async () => {
    const note = ["x = 1", "x = x + 10", "x = x * 2"].join("\n");
    const { results, varDefs } = await evaluate(note);
    // Each line reflects the value AT that line, not the final value.
    expect(results[0]).toMatchObject({ kind: "number", value: 1 });
    expect(results[1]).toMatchObject({ kind: "number", value: 11 });
    expect(results[2]).toMatchObject({ kind: "number", value: 22 });
    // varDefs record every assignment in order.
    expect(varDefs.map((v) => [v.name, v.line])).toEqual([
      ["x", 0],
      ["x", 1],
      ["x", 2],
    ]);
  });

  it("infers units through a chain of definitions", async () => {
    const note = [
      "flights:$ = 300 to 900",
      "days:day = 7",
      "food = days * 2 * 10:$/day",
      "food_per_day = food / days",
      "a = food_per_day * 2",
    ].join("\n");
    const { results } = await evaluate(note);
    const unit = (i: number) => {
      const r = results[i];
      return r && (r.kind === "number" || r.kind === "dist") ? r.unit : undefined;
    };
    expect(unit(0)).toMatchObject({ text: "$", declared: true }); // flights, annotated
    expect(unit(1)).toMatchObject({ text: "day", declared: true }); // days, annotated
    expect(unit(2)).toMatchObject({ text: "$", declared: false }); // food, inferred
    expect(unit(3)).toMatchObject({ text: "$/day", declared: false }); // food_per_day
    expect(unit(4)).toMatchObject({ text: "$/day", declared: false }); // a
  });

  it("flags a unit conflict when adding incompatible units", async () => {
    const note = ["cost:$ = 5", "days:day = 7", "bad = cost + days"].join("\n");
    const { results } = await evaluate(note);
    const r = results[2];
    const unit = r && r.kind === "number" ? r.unit : undefined;
    expect(unit?.conflict).toBeTruthy();
    // Value still computes (squiggle ignores our units).
    expect(r).toMatchObject({ kind: "number", value: 12 });
  });

  it("evaluates inline `=expr` spans embedded in prose", async () => {
    const note = [
      "flights = 400",
      "hotel = 540",
      "The trip is `=flights + hotel` total, or `=flights * 2` for two.",
    ].join("\n");
    const { inlineResults } = await evaluate(note);
    expect(inlineResults).toHaveLength(2);
    expect(inlineResults[0]).toMatchObject({ line: 2, index: 0, result: { kind: "number", value: 940 } });
    expect(inlineResults[1]).toMatchObject({ line: 2, index: 1, result: { kind: "number", value: 800 } });
  });

  it("collects named distributions with shape points for the right bar", async () => {
    const note = ["flights = 400 to 600", "hotel = 120 * 4", "total = flights + hotel"].join("\n");
    const { distributions } = await evaluate(note);
    const names = distributions.map((d) => d.name);
    expect(names).toEqual(["flights", "total"]); // hotel is a scalar, excluded
    const flights = distributions[0];
    expect(flights.xs.length).toBeGreaterThan(10);
    expect(flights.ys.length).toBe(flights.xs.length);
    expect(flights.p5).toBeLessThan(flights.p95);
  });
});
