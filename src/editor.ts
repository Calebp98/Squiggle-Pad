// The editing surface: a plain <textarea> on the left and a scroll-synced,
// line-aligned results column on the right. Both share identical monospace
// metrics so row N of results sits exactly beside line N of the textarea.
import { formatResult } from "./format";
import type { LineResult } from "./types";

export class Editor {
  readonly textarea: HTMLTextAreaElement;
  private readonly results: HTMLDivElement;
  private onInput?: (text: string) => void;

  constructor(root: HTMLElement) {
    root.classList.add("editor");
    root.innerHTML = `
      <textarea class="editor-input" spellcheck="false" wrap="off"
        autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>
      <div class="editor-results" aria-hidden="true"></div>
    `;
    this.textarea = root.querySelector(".editor-input")!;
    this.results = root.querySelector(".editor-results")!;

    this.textarea.addEventListener("input", () => this.onInput?.(this.textarea.value));
    // Mirror vertical scroll so result rows track their lines.
    this.textarea.addEventListener("scroll", () => {
      this.results.scrollTop = this.textarea.scrollTop;
    });
  }

  onChange(handler: (text: string) => void): void {
    this.onInput = handler;
  }

  get value(): string {
    return this.textarea.value;
  }

  /** Load note text without firing the change handler (avoids a save loop). */
  setValue(text: string): void {
    this.textarea.value = text;
    this.results.replaceChildren();
    this.results.scrollTop = this.textarea.scrollTop = 0;
  }

  focus(): void {
    this.textarea.focus();
  }

  /** Render one result row per note line, aligned by index. */
  render(results: (LineResult | null)[]): void {
    const lineCount = this.textarea.value.split("\n").length;
    const rows: HTMLElement[] = [];
    for (let i = 0; i < lineCount; i++) {
      const row = document.createElement("div");
      row.className = "result-row";
      const r = results[i];
      if (r && r.kind !== "empty") {
        const text = formatResult(r);
        if (r.kind === "error") {
          const span = document.createElement("span");
          span.className = "result-error";
          span.textContent = text;
          row.appendChild(span);
        } else {
          const val = document.createElement("span");
          val.className = "result-value";
          val.textContent = text;
          row.appendChild(val);
          if (r.kind === "dist" && r.sparkline) {
            const spark = document.createElement("span");
            spark.className = "result-spark";
            spark.textContent = r.sparkline;
            row.appendChild(spark);
          }
        }
      }
      rows.push(row);
    }
    this.results.replaceChildren(...rows);
    this.results.scrollTop = this.textarea.scrollTop;
  }
}
