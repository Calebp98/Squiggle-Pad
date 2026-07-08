// Worker glue: runs the evaluation core off the main thread so typing stays
// responsive. All squiggle-lang work happens here (and in evaluate.ts).
import { evaluate } from "./evaluate";
import type { EvalRequest, EvalResponse } from "./types";

self.onmessage = async (e: MessageEvent<EvalRequest>) => {
  const { generation, text, showUnits } = e.data;
  try {
    const { results, distributions, varDefs, inlineResults } = await evaluate(text, undefined, showUnits);
    self.postMessage({
      generation,
      results,
      distributions,
      varDefs,
      inlineResults,
    } satisfies EvalResponse);
  } catch {
    // A whole-program failure should not wedge the worker; return no results.
    self.postMessage({
      generation,
      results: [],
      distributions: [],
      varDefs: [],
      inlineResults: [],
    } satisfies EvalResponse);
  }
};
