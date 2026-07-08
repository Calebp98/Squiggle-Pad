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
import { distChartSvg } from "./distpanel";
import { compactNumber, formatResult } from "./format";
import { classifyLines, type ClassifiedLine } from "./program";
import type { DistSummary, LineResult } from "./types";

// --- Evaluation output, injected from the worker --------------------------
export const setResults = StateEffect.define<(LineResult | null)[]>();
export const setDists = StateEffect.define<DistSummary[]>();

export const resultsField = StateField.define<(LineResult | null)[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setResults)) return e.value;
    return value;
  },
});

export const distsField = StateField.define<DistSummary[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setDists)) return e.value;
    return value;
  },
});

// --- Variable lookup ------------------------------------------------------
interface VarEntry {
  value: LineResult | null;
  dist?: DistSummary;
}

// Map of every defined variable name to its current value (and distribution
// shape, if any), derived from the classified statement lines + eval output.
function varMap(
  classified: ClassifiedLine[],
  results: (LineResult | null)[],
  dists: DistSummary[]
): Map<string, VarEntry> {
  const distByName = new Map(dists.map((d) => [d.name, d]));
  const map = new Map<string, VarEntry>();
  for (const line of classified) {
    if (line.kind === "statement" && line.bindingKey) {
      map.set(line.bindingKey, {
        value: results[line.index] ?? null,
        dist: distByName.get(line.bindingKey),
      });
    }
  }
  return map;
}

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
    return wrap;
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
  const classified = classifyLines(doc.toString());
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
  // defined variable name.
  const names = new Set(
    classified.filter((c) => c.kind === "statement" && c.bindingKey).map((c) => c.bindingKey!)
  );
  if (names.size) {
    for (const c of classified) {
      if (c.kind !== "prose") continue;
      const lineFrom = doc.line(c.index + 1).from;
      const re = new RegExp(IDENT_RE.source, "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(c.text))) {
        if (names.has(m[0])) {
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

  // Markdown formatting.
  syntaxTree(state).iterate({
    enter: (node) => {
      const line1 = doc.lineAt(node.from).number;
      if (squiggleLine(line1)) return; // code line — leave it alone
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
        update.startState.field(distsField, false) !== update.state.field(distsField, false);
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
function renderVarPopup(name: string, entry: VarEntry): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "sq-popup";

  const title = document.createElement("div");
  title.className = "sq-popup-name";
  title.textContent = name;
  dom.appendChild(title);

  if (entry.dist) {
    dom.appendChild(distChartSvg(entry.dist, 46));
    const stat = document.createElement("div");
    stat.className = "sq-popup-stat";
    stat.textContent = `mean ${compactNumber(entry.dist.mean)} · 90% ${compactNumber(
      entry.dist.p5
    )}–${compactNumber(entry.dist.p95)}`;
    dom.appendChild(stat);
  } else {
    const v = document.createElement("div");
    v.className = "sq-popup-value";
    v.textContent = entry.value && entry.value.kind !== "empty" ? formatResult(entry.value) : "—";
    dom.appendChild(v);
  }
  return dom;
}

export const varTooltip = hoverTooltip((view, pos): Tooltip | null => {
  const { state } = view;
  const classified = classifyLines(state.doc.toString());
  const line = state.doc.lineAt(pos);
  const c = classified[line.number - 1];
  if (!c || c.kind !== "prose") return null; // only in prose

  const word = state.wordAt(pos);
  if (!word) return null;
  const text = state.sliceDoc(word.from, word.to);

  const entry = varMap(classified, state.field(resultsField), state.field(distsField)).get(text);
  if (!entry) return null;

  return {
    pos: word.from,
    end: word.to,
    above: true,
    create: () => ({ dom: renderVarPopup(text, entry) }),
  };
});
