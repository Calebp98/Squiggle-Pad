import { describe, expect, it } from "vitest";
import { div, equal, formatUnit, isDimensionless, mul, parseUnit, pow } from "./units";

describe("parseUnit + formatUnit", () => {
  it("round-trips simple and compound units", () => {
    expect(formatUnit(parseUnit("$"))).toBe("$");
    expect(formatUnit(parseUnit("day"))).toBe("day");
    expect(formatUnit(parseUnit("$/day"))).toBe("$/day");
    expect(formatUnit(parseUnit("$/day^2"))).toBe("$/day^2");
    expect(formatUnit(parseUnit("kg*m/s^2"))).toBe("kg·m/s^2");
  });

  it("formats dimensionless as empty", () => {
    expect(formatUnit(parseUnit(""))).toBe("");
    expect(isDimensionless(parseUnit(""))).toBe(true);
  });
});

describe("unit algebra", () => {
  it("multiplies and divides", () => {
    const dollar = parseUnit("$");
    const day = parseUnit("day");
    expect(formatUnit(mul(day, div(dollar, day)))).toBe("$"); // day * $/day = $
    expect(formatUnit(div(dollar, day))).toBe("$/day");
    expect(isDimensionless(div(dollar, dollar))).toBe(true);
  });

  it("raises to powers", () => {
    expect(formatUnit(pow(parseUnit("m"), 3))).toBe("m^3");
    expect(formatUnit(pow(parseUnit("s"), -2))).toBe("1/s^2");
  });

  it("compares by exponents regardless of order", () => {
    expect(equal(parseUnit("kg*m"), parseUnit("m*kg"))).toBe(true);
    expect(equal(parseUnit("$"), parseUnit("day"))).toBe(false);
  });
});
