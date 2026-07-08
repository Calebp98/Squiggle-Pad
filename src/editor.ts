// The editing surface: a CodeMirror 6 view with markdown live-preview and inline
// squiggle results. Exposes a small facade so main.ts doesn't touch CM internals.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  distsField,
  livePreview,
  resultsField,
  setDists,
  setResults,
  varTooltip,
} from "./livepreview";
import type { DistSummary, LineResult } from "./types";

// The URL of the markdown link at `pos`, if any. Walks up the syntax tree to the
// enclosing Link/URL node and reads its URL child.
function linkUrlAt(state: EditorState, pos: number): string | null {
  let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolve(pos, 1);
  while (node && node.name !== "Link" && node.name !== "URL") node = node.parent;
  if (!node) return null;
  if (node.name === "URL") return state.sliceDoc(node.from, node.to);
  const url = node.getChild("URL");
  return url ? state.sliceDoc(url.from, url.to) : null;
}

// Cmd/Ctrl+click a rendered link to open it in a new tab.
const openLinks = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.metaKey || event.ctrlKey) || event.button !== 0) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) return false;
    const url = linkUrlAt(view.state, pos);
    if (!url) return false;
    window.open(/^\w+:/.test(url) ? url : `https://${url}`, "_blank", "noopener,noreferrer");
    event.preventDefault();
    return true;
  },
});

// Font/precedence live in a CM theme so they beat CodeMirror's base theme
// (which otherwise forces monospace on .cm-scroller). Everything else is in
// style.css, keyed on the classes our decorations add.
const SERIF = "'Baskerville','Libre Baskerville','Baskerville Old Face',Georgia,serif";
const MONO = "'SF Mono','JetBrains Mono',Menlo,Consolas,monospace";
const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "#fff", color: "#000", fontSize: "17px" },
  ".cm-scroller": { fontFamily: SERIF, lineHeight: "1.65" },
  ".cm-line.cm-squiggle": { fontFamily: MONO, fontSize: "14px" },
});

export class Editor {
  private view: EditorView;
  private onInput?: (text: string) => void;
  private suppress = false;

  constructor(root: HTMLElement) {
    this.view = new EditorView({
      parent: root,
      state: EditorState.create({
        doc: "",
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(),
          theme,
          openLinks,
          varTooltip,
          EditorView.lineWrapping,
          resultsField,
          distsField,
          livePreview,
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !this.suppress) {
              this.onInput?.(this.view.state.doc.toString());
            }
          }),
        ],
      }),
    });
  }

  onChange(handler: (text: string) => void): void {
    this.onInput = handler;
  }

  get value(): string {
    return this.view.state.doc.toString();
  }

  /** Replace the whole document without firing onChange (avoids a save loop). */
  setValue(text: string): void {
    this.suppress = true;
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: text },
      selection: { anchor: 0 },
      effects: [setResults.of([]), setDists.of([])],
    });
    this.suppress = false;
  }

  setEval(results: (LineResult | null)[], distributions: DistSummary[]): void {
    this.view.dispatch({ effects: [setResults.of(results), setDists.of(distributions)] });
  }

  focus(): void {
    this.view.focus();
  }
}
