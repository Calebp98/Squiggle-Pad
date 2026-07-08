// Pure logic for classifying note lines and assembling a single squiggle program.
// Uses the standalone, synchronous `parse()` — no evaluation happens here.
import { parse } from "@quri/squiggle-lang";

export type LineKind = "prose" | "statement" | "expression";

export interface ClassifiedLine {
  index: number; // 0-based note line index
  text: string; // original line text
  kind: LineKind;
  bindingKey?: string; // key to look up in `bindings` after a run (squiggle lines only)
}

// Synthetic variable name for a bare-expression line. Leading `_` is a legal
// squiggle identifier and unlikely to collide with user names.
export const synthName = (index: number): string => `_l${index}`;

// A prose line never becomes squiggle. Markdown headers (`#`) and decorators
// (`@`) are excluded up front — `#` isn't a squiggle comment, so it wouldn't
// parse anyway, but this is cheaper and clearer.
function looksLikeProse(trimmed: string): boolean {
  return trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("@");
}

/**
 * Classify each physical line of the note top-to-bottom. Lone identifiers only
 * count as squiggle if the name was assigned on an earlier line (so a single
 * English word that happens to parse as an identifier stays prose).
 */
export function classifyLines(text: string): ClassifiedLine[] {
  const assigned = new Set<string>();
  return text.split("\n").map((lineText, index) => {
    const trimmed = lineText.trim();
    const line: ClassifiedLine = { index, text: lineText, kind: "prose" };

    if (looksLikeProse(trimmed)) return line;

    const parsed = parse(trimmed);
    if (!parsed.ok) return line; // natural language fails to parse -> prose

    const ast = parsed.value;
    if (ast.statements.length > 0) {
      const last = ast.statements[ast.statements.length - 1];
      const name = last.variable?.value;
      line.kind = "statement";
      line.bindingKey = name;
      if (name) assigned.add(name);
      return line;
    }

    if (ast.result) {
      if (ast.result.kind === "Identifier" && !assigned.has(ast.result.value)) {
        return line; // unknown lone identifier -> prose
      }
      line.kind = "expression";
      line.bindingKey = synthName(index);
      return line;
    }

    return line;
  });
}

/**
 * Assemble one squiggle program with exactly one program line per note line, so
 * error locations (1-based) map 1:1 back to note line indices. Prose and
 * excluded lines become blank lines.
 */
export function assembleProgram(
  lines: ClassifiedLine[],
  excluded: ReadonlySet<number> = new Set(),
  inlineExprs: ReadonlyMap<number, string[]> = new Map()
): string {
  return lines
    .map((line) => {
      if (excluded.has(line.index)) return "";
      if (line.kind === "prose") {
        // Prose can host inline `=expr` spans; evaluate them at this line's slot
        // so they see variables defined above (1:1 line mapping preserved).
        const exprs = inlineExprs.get(line.index);
        return exprs && exprs.length
          ? exprs.map((e, k) => `_e${line.index}_${k} = (${e})`).join("; ")
          : "";
      }
      if (line.kind === "statement") {
        // Emit verbatim, then snapshot the variable's value at this line into a
        // synthetic `_v{i}` binding (via `;`) so we can show the value *at this
        // point* even when the variable is reassigned later. A trailing `//`
        // comment simply skips the snapshot (we fall back to the final value).
        return line.bindingKey
          ? `${line.text.trim()}; _v${line.index} = ${line.bindingKey}`
          : line.text.trim();
      }
      // bare expression -> synthetic assignment
      return `${line.bindingKey} = (${line.text.trim()})`;
    })
    .join("\n");
}

// A line "looks like math" if it contains a digit, `=`, or an operator — used to
// decide whether a compile error should be shown or silently demoted to prose.
export function looksLikeMath(text: string): boolean {
  return /[0-9=]|[-+*/^]|\bto\b/.test(text);
}

// Inline evaluated expressions embedded in prose: `` `=expr` ``.
const INLINE_RE = /`=([^`\n]+)`/g;

export interface InlineExpr {
  expr: string;
  start: number; // offset of the opening backtick within the line
  end: number; // offset just past the closing backtick
}

export function findInlineExprs(text: string): InlineExpr[] {
  const out: InlineExpr[] = [];
  const re = new RegExp(INLINE_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({ expr: m[1].trim(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}
