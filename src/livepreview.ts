// CodeMirror 6 live-preview: renders markdown formatting in place and hides the
// raw syntax marks — except on the line the cursor is on, where marks reveal so
// you can edit them (Obsidian-style). Squiggle lines are left as monospace code
// and get their evaluated result rendered inline. Prose words that match a
// defined variable get a dotted underline and a hover popup with the value.
import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField, type Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  hoverTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { stripAnnotations } from "./annotations";
import { distChartSvg } from "./distpanel";
import { compactNumber, formatResult } from "./format";
import { classifyLines, findInlineExprs } from "./program";
import type { InlineResult, LineResult, VarDef } from "./types";

// Classify against annotation-stripped text (so `flights:$ = …` is recognised as
// squiggle), but keep line indices aligned with the raw document for positioning.
function cleanSource(text: string): string {
  return text
    .split("\n")
    .map((l) => stripAnnotations(l).clean)
    .join("\n");
}

// --- Evaluation output, injected from the worker --------------------------
export const setResults = StateEffect.define<(LineResult | null)[]>();
export const setVarDefs = StateEffect.define<VarDef[]>();

export const resultsField = StateField.define<(LineResult | null)[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setResults)) return e.value;
    return value;
  },
});

export const varDefsField = StateField.define<VarDef[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setVarDefs)) return e.value;
    return value;
  },
});

export const setInline = StateEffect.define<InlineResult[]>();

export const inlineField = StateField.define<InlineResult[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setInline)) return e.value;
    return value;
  },
});

const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/g;

// --- Inline result widget -------------------------------------------------
class ResultWidget extends WidgetType {
  constructor(private readonly res: LineResult) {
    super();
  }

  eq(other: ResultWidget): boolean {
    return JSON.stringify(this.res) === JSON.stringify(other.res);
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-result-inline";
    const text = formatResult(this.res);
    if (this.res.kind === "error") {
      const e = document.createElement("span");
      e.className = "cm-result-error";
      e.textContent = text;
      wrap.appendChild(e);
      return wrap;
    }
    const v = document.createElement("span");
    v.className = "cm-result-value";
    v.textContent = text;
    wrap.appendChild(v);
    if (this.res.kind === "dist" && this.res.sparkline) {
      const s = document.createElement("span");
      s.className = "cm-result-spark";
      s.textContent = this.res.sparkline;
      wrap.appendChild(s);
    }
    const unit = this.res.kind === "number" || this.res.kind === "dist" ? this.res.unit : undefined;
    if (unit) {
      const span = document.createElement("span");
      if (unit.conflict) {
        span.className = "cm-unit-conflict";
        span.textContent = "⚠ " + unit.conflict;
      } else {
        span.className = unit.declared ? "cm-unit-declared" : "cm-unit-inferred";
        span.textContent = unit.text;
      }
      wrap.appendChild(span);
    }
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

// The computed value of an inline `=expr`, shown in place of the raw span.
class InlineResultWidget extends WidgetType {
  constructor(private readonly res: LineResult) {
    super();
  }
  eq(other: InlineResultWidget): boolean {
    return JSON.stringify(this.res) === JSON.stringify(other.res);
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-inline-result";
    span.textContent = formatResult(this.res);
    return span;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

// A bullet glyph that replaces a `-`/`*` list marker in preview mode.
class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const s = document.createElement("span");
    s.className = "cm-bullet";
    s.textContent = "•";
    return s;
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const results = state.field(resultsField);
  const deco: Range<Decoration>[] = [];

  // Lines (1-based) that contain a cursor/selection — marks reveal on these,
  // but only while the editor is focused, so an unfocused note reads as clean
  // rendered markdown.
  const active = new Set<number>();
  if (view.hasFocus) {
    for (const r of state.selection.ranges) {
      const a = doc.lineAt(r.from).number;
      const b = doc.lineAt(r.to).number;
      for (let n = a; n <= b; n++) active.add(n);
    }
  }

  // Classify every line so we know which are squiggle (code) vs prose.
  const classified = classifyLines(cleanSource(doc.toString()));
  const squiggleLine = (line1: number): boolean => {
    const c = classified[line1 - 1];
    return !!c && c.kind !== "prose";
  };

  const eatSpaces = (to: number): number => {
    let end = to;
    while (end < doc.length && doc.sliceString(end, end + 1) === " ") end++;
    return end;
  };
  const hide = (from: number, to: number): void => {
    if (to > from) deco.push(Decoration.replace({}).range(from, to));
  };

  // Inline `=expr` spans in prose, with their computed values.
  const inline = state.field(inlineField);
  const inlineByKey = new Map<string, LineResult>();
  for (const ir of inline) inlineByKey.set(`${ir.line}:${ir.index}`, ir.result);
  const evalSpans: { from: number; to: number; active: boolean; result?: LineResult }[] = [];
  for (const c of classified) {
    if (c.kind !== "prose") continue;
    const rawLine = doc.line(c.index + 1);
    const activeHere = active.has(c.index + 1);
    findInlineExprs(rawLine.text).forEach((s, k) => {
      evalSpans.push({
        from: rawLine.from + s.start,
        to: rawLine.from + s.end,
        active: activeHere,
        result: inlineByKey.get(`${c.index}:${k}`),
      });
    });
  }
  const inEvalSpan = (pos: number): boolean => evalSpans.some((s) => pos >= s.from && pos < s.to);
  const inReplacedSpan = (pos: number): boolean =>
    evalSpans.some((s) => !s.active && s.result && pos >= s.from && pos < s.to);

  // Squiggle lines: monospace styling + inline result widget.
  for (const c of classified) {
    if (c.kind === "prose") continue;
    const line = doc.line(c.index + 1);
    deco.push(Decoration.line({ class: "cm-squiggle" }).range(line.from));
    const res = results[c.index];
    if (res && res.kind !== "empty") {
      deco.push(Decoration.widget({ widget: new ResultWidget(res), side: 1 }).range(line.to));
    }
  }

  // Variable references in prose: dotted underline for words that match a
  // variable name, but only where the reference comes *after* the variable's
  // first definition.
  const firstDef = new Map<string, number>();
  for (const c of classified) {
    if (c.kind === "statement" && c.bindingKey && !firstDef.has(c.bindingKey)) {
      firstDef.set(c.bindingKey, c.index);
    }
  }
  if (firstDef.size) {
    for (const c of classified) {
      if (c.kind !== "prose") continue;
      const rawLine = doc.line(c.index + 1);
      const lineFrom = rawLine.from;
      const re = new RegExp(IDENT_RE.source, "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(rawLine.text))) {
        const def = firstDef.get(m[0]);
        if (def !== undefined && def < c.index && !inEvalSpan(lineFrom + m.index)) {
          deco.push(
            Decoration.mark({ class: "cm-varref" }).range(
              lineFrom + m.index,
              lineFrom + m.index + m[0].length
            )
          );
        }
      }
    }
  }

  // Replace inactive inline `=expr` spans with their computed value.
  for (const s of evalSpans) {
    if (!s.active && s.result) {
      deco.push(Decoration.replace({ widget: new InlineResultWidget(s.result) }).range(s.from, s.to));
    }
  }

  // Markdown formatting.
  syntaxTree(state).iterate({
    enter: (node) => {
      const line1 = doc.lineAt(node.from).number;
      if (squiggleLine(line1)) return; // code line — leave it alone
      if (inReplacedSpan(node.from)) return; // handled by the inline-result widget
      const activeHere = active.has(line1);
      const name = node.name;

      if (/^ATXHeading[1-6]$/.test(name)) {
        const level = Number(name.slice(-1));
        deco.push(Decoration.line({ class: `cm-h${level}` }).range(doc.lineAt(node.from).from));
        return;
      }
      switch (name) {
        case "HeaderMark":
        case "QuoteMark":
          if (!activeHere) hide(node.from, eatSpaces(node.to));
          break;
        case "Emphasis":
          deco.push(Decoration.mark({ class: "cm-em" }).range(node.from, node.to));
          break;
        case "StrongEmphasis":
          deco.push(Decoration.mark({ class: "cm-strong" }).range(node.from, node.to));
          break;
        case "InlineCode":
          deco.push(Decoration.mark({ class: "cm-code" }).range(node.from, node.to));
          break;
        case "EmphasisMark":
        case "CodeMark":
          if (!activeHere) hide(node.from, node.to);
          break;
        case "ListMark": {
          const mark = doc.sliceString(node.from, node.to);
          if (!activeHere && /^[-*+]$/.test(mark)) {
            deco.push(
              Decoration.replace({ widget: new BulletWidget() }).range(node.from, eatSpaces(node.to))
            );
          }
          break;
        }
        case "Blockquote":
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) {
            deco.push(Decoration.line({ class: "cm-quote" }).range(doc.line(n).from));
          }
          break;
        case "Link":
          deco.push(Decoration.mark({ class: "cm-link" }).range(node.from, node.to));
          break;
        case "LinkMark":
        case "URL":
          if (!activeHere) hide(node.from, node.to);
          break;
      }
    },
  });

  return Decoration.set(deco, true);
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate): void {
      const changed =
        update.startState.field(resultsField, false) !== update.state.field(resultsField, false) ||
        update.startState.field(varDefsField, false) !== update.state.field(varDefsField, false) ||
        update.startState.field(inlineField, false) !== update.state.field(inlineField, false);
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        update.focusChanged ||
        changed
      ) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations }
);

// --- Hover popup for variable references ----------------------------------
// The value block for one definition: a mini chart for distributions, or the
// formatted scalar/other value.
function unitSpan(unit: NonNullable<Extract<LineResult, { kind: "number" }>["unit"]>): HTMLElement {
  const span = document.createElement("span");
  if (unit.conflict) {
    span.className = "sq-popup-unit conflict";
    span.textContent = "⚠ " + unit.conflict;
  } else {
    span.className = "sq-popup-unit " + (unit.declared ? "declared" : "inferred");
    span.textContent = unit.text;
  }
  return span;
}

function valueBlock(def: VarDef): HTMLElement {
  const block = document.createElement("div");
  block.className = "sq-popup-block";
  const unit = def.value.kind === "number" || def.value.kind === "dist" ? def.value.unit : undefined;
  if (def.dist) {
    block.appendChild(distChartSvg(def.dist, 42));
    const stat = document.createElement("div");
    stat.className = "sq-popup-stat";
    stat.textContent = `mean ${compactNumber(def.dist.mean)} · 90% ${compactNumber(
      def.dist.p5
    )}–${compactNumber(def.dist.p95)}`;
    if (unit) stat.appendChild(unitSpan(unit));
    block.appendChild(stat);
  } else {
    const v = document.createElement("div");
    v.className = "sq-popup-value";
    v.textContent = def.value.kind !== "empty" ? formatResult(def.value) : "—";
    if (unit) v.appendChild(unitSpan(unit));
    block.appendChild(v);
  }
  return block;
}

function label(text: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "sq-popup-label";
  el.textContent = text;
  return el;
}

// `here` is the value at the reference point; `final` is the last assignment.
// Both are shown only when the variable is reassigned between them.
function renderVarPopup(name: string, here: VarDef, final: VarDef): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "sq-popup";

  const title = document.createElement("div");
  title.className = "sq-popup-name";
  title.textContent = name;
  dom.appendChild(title);

  if (final.line !== here.line) {
    dom.appendChild(label("at this point"));
    dom.appendChild(valueBlock(here));
    dom.appendChild(label("final value"));
    dom.appendChild(valueBlock(final));
  } else {
    dom.appendChild(valueBlock(here));
  }
  return dom;
}

export const varTooltip = hoverTooltip((view, pos): Tooltip | null => {
  const { state } = view;
  const classified = classifyLines(cleanSource(state.doc.toString()));
  const line = state.doc.lineAt(pos);
  const c = classified[line.number - 1];
  if (!c || c.kind !== "prose") return null; // only in prose

  const word = state.wordAt(pos);
  if (!word) return null;
  const name = state.sliceDoc(word.from, word.to);

  // All definitions of this name, and the ones at/before the reference line.
  const defs = state.field(varDefsField).filter((d) => d.name === name);
  if (!defs.length) return null;
  const before = defs.filter((d) => d.line < c.index);
  if (!before.length) return null; // reference precedes any definition

  const here = before[before.length - 1];
  const final = defs[defs.length - 1];

  return {
    pos: word.from,
    end: word.to,
    above: true,
    create: () => ({ dom: renderVarPopup(name, here, final) }),
  };
});
