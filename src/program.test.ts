import { describe, expect, it } from "vitest";
import { assembleProgram, classifyLines, looksLikeMath } from "./program";

describe("classifyLines", () => {
  const kindsOf = (text: string) => classifyLines(text).map((l) => l.kind);

  it("treats blank, header, and decorator lines as prose", () => {
    expect(kindsOf("")).toEqual(["prose"]);
    expect(kindsOf("# Budget")).toEqual(["prose"]);
    expect(kindsOf("@name")).toEqual(["prose"]);
  });

  it("treats natural language as prose", () => {
    expect(kindsOf("Buy 3 apples at the store")).toEqual(["prose"]);
    expect(kindsOf("Probably fine if under 1.5k")).toEqual(["prose"]);
  });

  it("classifies assignments as statements and records the var name", () => {
    const [line] = classifyLines("flights = 400 to 600");
    expect(line.kind).toBe("statement");
    expect(line.bindingKey).toBe("flights");
  });

  it("classifies function definitions as statements named by the function", () => {
    const [line] = classifyLines("f(x) = x * 2");
    expect(line.kind).toBe("statement");
    expect(line.bindingKey).toBe("f");
  });

  it("classifies bare expressions and gives them a synthetic binding key", () => {
    const [line] = classifyLines("400 to 600");
    expect(line.kind).toBe("expression");
    expect(line.bindingKey).toBe("_l0");
  });

  it("treats an unknown lone identifier as prose but a known one as expression", () => {
    const lines = classifyLines("hello\ntotal = 5\ntotal");
    expect(lines[0].kind).toBe("prose"); // 'hello' never assigned
    expect(lines[1].kind).toBe("statement");
    expect(lines[2].kind).toBe("expression"); // 'total' assigned above
  });

  it("keeps variables in scope for later lines", () => {
    const kinds = kindsOf("x = 10\ny = x * 3\nSome prose\ny + 1");
    expect(kinds).toEqual(["statement", "statement", "prose", "expression"]);
  });
});

describe("assembleProgram", () => {
  it("preserves 1:1 line mapping with blanks for prose and snapshots vars", () => {
    const lines = classifyLines("x = 10\nSome prose here\nx * 2");
    const code = assembleProgram(lines);
    expect(code.split("\n")).toEqual(["x = 10; _v0 = x", "", "_l2 = (x * 2)"]);
  });

  it("blanks out excluded lines", () => {
    const lines = classifyLines("x = 10\ny = x + 1");
    const code = assembleProgram(lines, new Set([0]));
    expect(code.split("\n")).toEqual(["", "y = x + 1; _v1 = y"]);
  });
});

describe("looksLikeMath", () => {
  it("is true for formulas and false for plain words", () => {
    expect(looksLikeMath("400 to 600")).toBe(true);
    expect(looksLikeMath("x = 5")).toBe(true);
    expect(looksLikeMath("hello world")).toBe(false);
  });
});
