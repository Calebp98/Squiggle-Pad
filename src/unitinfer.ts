// Infer the unit of a note line by walking squiggle's parse tree and applying
// dimensional rules. This never evaluates anything and never throws out to the
// caller — on anything it can't reason about it yields a dimensionless unit.
import { parse } from "@quri/squiggle-lang";
import type { LiteralUnit } from "./annotations";
import { div, equal, formatUnit, isDimensionless, mul, pow, type Unit } from "./units";

export interface UnitResult {
  unit: Unit;
  conflict: string | null;
}

// Functions whose result carries the unit of their first argument.
const FIRST_ARG_UNIT = new Set([
  "normal", "lognormal", "uniform", "triangular", "mixture", "mx", "min", "max",
  "abs", "mean", "median", "truncate", "truncateLeft", "truncateRight", "floor",
  "ceil", "round", "sum",
]);

const fmt = (u: Unit): string => formatUnit(u) || "1";

interface Ctx {
  literals: LiteralUnit[];
  env: Map<string, Unit>;
  src: string;
}

// A constant integer value for an exponent node, or null if not constant.
function constInt(node: AstNode, src: string): number | null {
  if (node?.kind === "Float") {
    const v = parseFloat(src.slice(node.location.start.offset, node.location.end.offset));
    return Number.isInteger(v) ? v : null;
  }
  if (node?.kind === "UnaryCall" && node.op === "-") {
    const inner = constInt(node.arg!, src);
    return inner === null ? null : -inner;
  }
  return null;
}

// Minimal shape of the AST nodes we touch.
interface AstNode {
  kind: string;
  op?: string;
  value?: string;
  args?: AstNode[];
  arg?: AstNode;
  fn?: AstNode;
  location: { start: { offset: number }; end: { offset: number } };
}

function infer(node: AstNode | null | undefined, ctx: Ctx): UnitResult {
  if (!node) return { unit: {}, conflict: null };
  switch (node.kind) {
    case "Float": {
      const lit = ctx.literals.find((l) => l.offset === node.location.start.offset);
      return { unit: lit ? lit.unit : {}, conflict: null };
    }
    case "Identifier":
      return { unit: ctx.env.get(node.value!) ?? {}, conflict: null };
    case "UnaryCall":
      return node.op === "-" ? infer(node.arg, ctx) : { unit: {}, conflict: null };
    case "InfixCall": {
      const a = infer(node.args![0], ctx);
      const b = infer(node.args![1], ctx);
      const conflict = a.conflict ?? b.conflict;
      switch (node.op) {
        case "*":
        case ".*":
          return { unit: mul(a.unit, b.unit), conflict };
        case "/":
        case "./":
          return { unit: div(a.unit, b.unit), conflict };
        case "+":
        case "-":
        case ".+":
        case ".-":
          if (!equal(a.unit, b.unit)) {
            return { unit: a.unit, conflict: conflict ?? `${fmt(a.unit)} ${node.op} ${fmt(b.unit)}` };
          }
          return { unit: a.unit, conflict };
        case "to":
          if (!equal(a.unit, b.unit)) {
            return { unit: a.unit, conflict: conflict ?? `${fmt(a.unit)} to ${fmt(b.unit)}` };
          }
          return { unit: a.unit, conflict };
        case "^": {
          const n = constInt(node.args![1], ctx.src);
          if (n === null) {
            return isDimensionless(a.unit)
              ? { unit: {}, conflict }
              : { unit: {}, conflict: conflict ?? `non-constant exponent on ${fmt(a.unit)}` };
          }
          return { unit: pow(a.unit, n), conflict };
        }
        default:
          return { unit: {}, conflict }; // comparisons etc. -> dimensionless
      }
    }
    case "Call": {
      const name = node.fn?.value;
      const args = (node.args ?? []).map((a) => infer(a, ctx));
      const conflict = args.map((x) => x.conflict).find(Boolean) ?? null;
      if (name && FIRST_ARG_UNIT.has(name) && args.length) {
        return { unit: args[0].unit, conflict };
      }
      return { unit: {}, conflict };
    }
    default:
      return { unit: {}, conflict: null };
  }
}

export interface InferParams {
  clean: string;
  isStatement: boolean;
  literals: LiteralUnit[];
  declaredUnit?: Unit;
  env: Map<string, Unit>;
}

// The final unit for a line, applying a declared unit as an override (and
// flagging when the inferred unit contradicts it).
export function inferLineUnit(p: InferParams): { unit: Unit; declared: boolean; conflict: string | null } {
  let inferred: UnitResult = { unit: {}, conflict: null };
  try {
    const parsed = parse(p.clean);
    if (parsed.ok) {
      const prog = parsed.value as { result?: AstNode; statements: { value: AstNode }[] };
      const node =
        prog.result ?? (prog.statements.length ? prog.statements[prog.statements.length - 1].value : null);
      inferred = infer(node, { literals: p.literals, env: p.env, src: p.clean });
    }
  } catch {
    inferred = { unit: {}, conflict: null };
  }

  if (p.declaredUnit) {
    let conflict = inferred.conflict;
    if (!isDimensionless(inferred.unit) && !equal(inferred.unit, p.declaredUnit)) {
      conflict = conflict ?? `declared ${fmt(p.declaredUnit)} but computed ${fmt(inferred.unit)}`;
    }
    return { unit: p.declaredUnit, declared: true, conflict };
  }
  return { unit: inferred.unit, declared: false, conflict: inferred.conflict };
}
