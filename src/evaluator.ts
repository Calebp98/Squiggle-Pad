// Main-thread facade over the evaluation worker: debounces input, tags each
// request with a generation number, and drops stale responses.
import type { EvalRequest, EvalResponse } from "./types";

export type ResultsHandler = (response: EvalResponse) => void;

export class Evaluator {
  private worker: Worker;
  private generation = 0;
  private latestApplied = -1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly debounceMs: number;
  private showUnits = true;
  private lastText: string | null = null;

  constructor(onResults: ResultsHandler, debounceMs = 200) {
    this.debounceMs = debounceMs;
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (e: MessageEvent<EvalResponse>) => {
      // Drop responses older than the newest one we've already shown.
      if (e.data.generation < this.latestApplied) return;
      this.latestApplied = e.data.generation;
      onResults(e.data);
    };
  }

  private post(text: string): void {
    const request: EvalRequest = {
      generation: ++this.generation,
      text,
      showUnits: this.showUnits,
    };
    this.worker.postMessage(request);
  }

  /** Schedule an evaluation of `text` after the debounce interval. */
  update(text: string): void {
    this.lastText = text;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.post(text), this.debounceMs);
  }

  /** Toggle unit display; re-evaluates the current note immediately. */
  setShowUnits(show: boolean): void {
    this.showUnits = show;
    if (this.lastText !== null) this.post(this.lastText);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.worker.terminate();
  }
}
