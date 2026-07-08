import { describe, expect, it } from "vitest";
import { stripAnnotations } from "./annotations";
import { formatUnit } from "./units";

describe("stripAnnotations", () => {
  it("strips a declaration and records the declared unit", () => {
    const a = stripAnnotations("flights:$ = 300 to 900");
    expect(a.clean).toBe("flights = 300 to 900");
    expect(a.declaredName).toBe("flights");
    expect(formatUnit(a.declaredUnit!)).toBe("$");
    expect(a.literals).toEqual([]);
  });

  it("strips a compound declared unit", () => {
    const a = stripAnnotations("rate:$/day = 10");
    expect(a.clean).toBe("rate = 10");
    expect(formatUnit(a.declaredUnit!)).toBe("$/day");
  });

  it("strips a typed literal and points its offset at the number", () => {
    const a = stripAnnotations("food = days * 2 * 10:$/day");
    expect(a.clean).toBe("food = days * 2 * 10");
    expect(a.declaredUnit).toBeUndefined();
    expect(a.literals).toHaveLength(1);
    const lit = a.literals[0];
    expect(a.clean.slice(lit.offset, lit.offset + 2)).toBe("10");
    expect(formatUnit(lit.unit)).toBe("$/day");
  });

  it("handles a bare typed literal", () => {
    const a = stripAnnotations("10:$");
    expect(a.clean).toBe("10");
    expect(a.literals[0].offset).toBe(0);
    expect(formatUnit(a.literals[0].unit)).toBe("$");
  });

  it("leaves ordinary lines and colons-in-prose untouched", () => {
    expect(stripAnnotations("food_per_day = food / days").clean).toBe("food_per_day = food / days");
    expect(stripAnnotations("Meeting at 3:30 pm").clean).toBe("Meeting at 3:30 pm");
    expect(stripAnnotations("Note: buy milk").clean).toBe("Note: buy milk");
  });
});
