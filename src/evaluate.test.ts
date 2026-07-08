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

    const r = await evaluate(note);
    expect(r[0]).toBeNull(); // header
    expect(r[1]?.kind).toBe("dist"); // flights
    expect(r[2]).toMatchObject({ kind: "number", value: 480 }); // hotel
    expect(r[3]).toBeNull(); // prose
    expect(r[4]?.kind).toBe("dist"); // total uses earlier vars
  });

  it("produces a sparkline and 90% interval for a distribution", async () => {
    const [res] = await evaluate("100 to 200");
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
    const r = await evaluate(note);
    expect(r[0]).toMatchObject({ kind: "number", value: 10 });
    expect(r[1]?.kind).toBe("error");
    expect(r[2]).toMatchObject({ kind: "number", value: 20 });
  });

  it("cascades an error to downstream lines that depend on a broken line", async () => {
    const note = ["x = missingVar", "y = x + 1"].join("\n");
    const r = await evaluate(note);
    expect(r[0]?.kind).toBe("error");
    expect(r[1]?.kind).toBe("error"); // y references x, which never got defined
  });

  it("treats an unparseable line as prose (shows nothing), not an error", async () => {
    // A syntactically broken line can't be told apart from prose, so it stays
    // quiet rather than flagging an error mid-edit.
    const r = await evaluate("x = )(&");
    expect(r[0]).toBeNull();
  });

  it("returns nothing for a note with no squiggle", async () => {
    const r = await evaluate("Just some plain notes\nNothing to compute here");
    expect(r).toEqual([null, null]);
  });
});
