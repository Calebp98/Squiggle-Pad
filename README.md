# Squiggle Pad

A minimalist notepad where notes are plain text, but any line that is valid
[Squiggle](https://github.com/quantified-uncertainty/squiggle) shows its result
live in the right-hand margin — Soulver-style. Variables defined earlier in a
note flow down to later lines, so you can sketch probabilistic estimates inline
with prose.

```
# Trip budget

flights = 400 to 600      495 (401–601)  ▁▂▃▄▆██▇▆▄▂▁
hotel = 120 * 4           480
Some prose is ignored.
total = flights + hotel   975 (881–1.08K) ▁▂▃▄▆██▇▆▄▂▁

Probably fine if under 1500.
```

## Run it

```sh
npm install
npm start          # builds, then serves on http://localhost:3210
```

For development with hot reload, run the API server and Vite dev server together:

```sh
node server.mjs    # note file API on :3210
npm run dev        # Vite dev server, proxies /api to :3210
```

Notes are saved as `.md` files in `notes/` (autosaved 1s after you stop typing).
Since the project lives in Dropbox, notes sync for free.

## Tests

```sh
npm test           # vitest: line classification, formatting, full eval pipeline
```

## How it works

- The editor is **CodeMirror 6 with live-preview markdown**: headings, bold,
  italic, inline code, bullet lists, blockquotes, and links render in place, and
  the raw syntax marks reveal only on the line your cursor is on. Prose is set in
  **Baskerville**; formula lines stay monospace.
- **Inline calculations in prose.** Embed `` `=expr` `` in a sentence and it
  evaluates in the note's variable context, showing the value in place
  (e.g. "The trip is `` `=flights + hotel` `` total" reads as "The trip is 940
  total"). Click into the line to reveal and edit the raw expression. Plain
  `` `backticks` `` without `=` stay as ordinary monospace code.
- **Cmd/Ctrl+K** inserts a markdown link (wrapping the selection as the link
  text); **Cmd/Ctrl+click** a rendered link to open it in a new tab.
- **Units & type inference.** Annotate a variable with a unit (`flights:$ = 300 to 600`,
  `days:day = 7`) or tag a literal (`10:$/day`). Units then propagate through the
  math — `×` multiplies, `/` divides, `+`/`-` require a match — so
  `food_per_day = food / days` infers `$/day`. Declared units show in dark blue,
  inferred units in light blue, and dimensional conflicts (e.g. `$ + day`) are
  flagged. Units also appear in the hover popup for a variable. A **units**
  checkbox in the status bar turns the whole display on/off (remembered across
  sessions). Annotations are stripped before evaluation, so values are
  unaffected either way.
- **Copy with results** (button in the status bar) copies the note as plain
  markdown with each computed value inlined in a `{{= … }}` marker — paste it
  into Google Docs, email, etc. and readers without the app still see the
  results. Distributions export as their mean, 90% CI, and kind
  (e.g. `494 (90% CI 397–587, lognormal)`) — no histogram. Pasting an exported
  note back into the editor strips the markers and recalculates, so results
  never accumulate.
- Prose words that match a **variable defined earlier** get a faint dotted
  underline; hover one for a popup with its value (or a mini distribution chart
  + mean/90% interval). If the variable is reassigned later, the popup shows both
  the value *at that point* in the note and the *final* value.
- Each note line is classified with Squiggle's standalone `parse()`: blank /
  `#` / `@` lines and anything that doesn't parse are **prose**; assignments and
  expressions are **squiggle**. A lone identifier only counts if it was assigned
  earlier in the note.
- Squiggle lines are assembled into one program (bare expressions get a
  synthetic `_lN` binding) with a 1:1 line mapping, run in a web worker, and each
  line's value is read back from the run's bindings.
- If a line fails at runtime, it's flagged with `⚠` and dropped from the program,
  then the rest re-runs — so one broken formula doesn't blank out the note.
- Each squiggle line shows its result inline (distributions as mean + 90%
  interval + Squiggle's 20-char unicode sparkline). Every **named** distribution
  also gets a card in the **right-hand bar**: a small PDF chart with a labelled
  x-axis (domain), a "density" y-axis, a mean marker, and the variable name
  below. Runs use 500 samples with a fixed seed (deterministic, no jitter).

## Not supported (v1)

- Multi-line expressions — each line must be self-contained.
- A syntactically broken line can't be told apart from prose, so it shows
  nothing rather than an error (runtime errors on parseable lines *are* shown).
