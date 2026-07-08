// Extract our custom unit annotations from a note line, producing clean squiggle
// (so the value evaluator never sees `:unit`) plus the unit metadata for
// inference. Two forms are recognised:
//   - a declaration:      `name:unit = expr`
//   - a typed literal:    `10:$/day`  (a number immediately followed by `:unit`)
import { parseUnit, type Unit } from "./units";

const UNIT_SRC =
  "[A-Za-z$%][A-Za-z0-9$%_]*(?:\\^-?\\d+)?(?:\\s*[*/·]\\s*[A-Za-z$%][A-Za-z0-9$%_]*(?:\\^-?\\d+)?)*";
const DECL_RE = new RegExp(`^(\\s*)([$_a-z][A-Za-z0-9_$]*)\\s*:\\s*(${UNIT_SRC})\\s*=(?!=)([\\s\\S]*)$`);
// A number directly followed by `:unit` (no spaces), so ternaries like `a ? 1 : b`
// and dict keys don't match.
const LIT_RE = new RegExp(`(\\d+(?:\\.\\d+)?):(${UNIT_SRC})`, "g");

export interface LiteralUnit {
  offset: number; // start offset of the number within `clean`
  unit: Unit;
}

export interface Annotation {
  clean: string; // the line with all `:unit` annotations removed
  declaredName?: string;
  declaredUnit?: Unit;
  literals: LiteralUnit[];
}

export function stripAnnotations(raw: string): Annotation {
  let cleanPrefix = "";
  let exprRaw = raw;
  let declaredName: string | undefined;
  let declaredUnit: Unit | undefined;

  const decl = raw.match(DECL_RE);
  if (decl) {
    declaredName = decl[2];
    declaredUnit = parseUnit(decl[3]);
    cleanPrefix = `${decl[1]}${decl[2]} =`;
    exprRaw = decl[4]; // everything after the '='
  }

  let cleanExpr = "";
  let last = 0;
  const literals: LiteralUnit[] = [];
  LIT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = LIT_RE.exec(exprRaw))) {
    cleanExpr += exprRaw.slice(last, m.index);
    literals.push({ offset: cleanPrefix.length + cleanExpr.length, unit: parseUnit(m[2]) });
    cleanExpr += m[1];
    last = m.index + m[0].length;
  }
  cleanExpr += exprRaw.slice(last);

  return { clean: cleanPrefix + cleanExpr, declaredName, declaredUnit, literals };
}
