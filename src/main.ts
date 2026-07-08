import "./style.css";
import { deleteNote, listNotes, readNote, writeNote, type NoteMeta } from "./api";
import { DistPanel } from "./distpanel";
import { Editor } from "./editor";
import { Evaluator } from "./evaluator";
import { exportWithResults } from "./markdownexport";
import { Sidebar } from "./sidebar";
import type { LineResult } from "./types";

const app = document.getElementById("app")!;
app.innerHTML = `
  <aside id="sidebar"></aside>
  <main id="main">
    <div id="workspace">
      <div id="editor"></div>
      <aside id="distbar"></aside>
    </div>
    <div id="statusbar">
      <div class="statusbar-left">
        <button id="copy-md" title="Copy the note with computed results inline, for pasting elsewhere">Copy with results</button>
        <label id="units-label"><input type="checkbox" id="units-toggle" /> units</label>
      </div>
      <span id="save-status"></span>
    </div>
  </main>
`;

const editor = new Editor(document.getElementById("editor")!);
const distPanel = new DistPanel(document.getElementById("distbar")!);
const saveStatus = document.getElementById("save-status")!;
const copyButton = document.getElementById("copy-md") as HTMLButtonElement;
const unitsToggle = document.getElementById("units-toggle") as HTMLInputElement;

let lastResults: (LineResult | null)[] = [];

const evaluator = new Evaluator((response) => {
  lastResults = response.results;
  editor.setEval(response.results, response.varDefs, response.inlineResults);
  distPanel.render(response.distributions);
});

// Units on/off (persisted). Set before the first evaluation on boot.
const showUnits = localStorage.getItem("sqpad-units") !== "off";
unitsToggle.checked = showUnits;
evaluator.setShowUnits(showUnits);
unitsToggle.addEventListener("change", () => {
  localStorage.setItem("sqpad-units", unitsToggle.checked ? "on" : "off");
  evaluator.setShowUnits(unitsToggle.checked);
});

// --- Copy note with inline results ---------------------------------------
async function copyWithResults(): Promise<void> {
  const markdown = exportWithResults(editor.value, lastResults);
  try {
    await navigator.clipboard.writeText(markdown);
    copyButton.textContent = "copied ✓";
  } catch {
    copyButton.textContent = "copy failed";
  }
  setTimeout(() => (copyButton.textContent = "Copy with results"), 1500);
}
copyButton.addEventListener("click", () => void copyWithResults());

// --- Autosave -------------------------------------------------------------
let currentNote: string | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
const SAVE_DEBOUNCE_MS = 1000;

function setStatus(text: string): void {
  saveStatus.textContent = text;
}

async function flushSave(): Promise<void> {
  if (!dirty || !currentNote) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const name = currentNote;
  const content = editor.value;
  dirty = false;
  try {
    await writeNote(name, content);
    if (currentNote === name && !dirty) setStatus("saved");
  } catch (err) {
    dirty = true;
    setStatus("save failed");
    console.error(err);
  }
}

function scheduleSave(): void {
  dirty = true;
  setStatus("●");
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
}

// --- Sidebar + note switching --------------------------------------------
const sidebar = new Sidebar(document.getElementById("sidebar")!, {
  onSelect: (name) => void openNote(name),
  onCreate: (name) => void createNote(name),
  onDelete: (name) => void removeNote(name),
});

async function refreshList(): Promise<NoteMeta[]> {
  const notes = await listNotes();
  sidebar.setNotes(notes);
  return notes;
}

async function openNote(name: string): Promise<void> {
  await flushSave();
  const content = await readNote(name);
  currentNote = name;
  dirty = false;
  editor.setValue(content);
  sidebar.setActive(name);
  setStatus("saved");
  evaluator.update(editor.value); // editor.value is marker-stripped
  editor.focus();
}

async function createNote(name: string): Promise<void> {
  await flushSave();
  await writeNote(name, "");
  await refreshList();
  await openNote(name);
}

async function removeNote(name: string): Promise<void> {
  await deleteNote(name);
  if (currentNote === name) {
    currentNote = null;
    editor.setValue("");
    sidebar.setActive(null);
    setStatus("");
  }
  const notes = await refreshList();
  if (currentNote === null && notes.length) await openNote(notes[0].name);
}

editor.onChange((text) => {
  evaluator.update(text);
  if (currentNote) scheduleSave();
});

// Flush pending saves before the tab goes away.
window.addEventListener("beforeunload", () => void flushSave());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void flushSave();
});

// --- Boot -----------------------------------------------------------------
async function boot(): Promise<void> {
  const notes = await refreshList();
  if (notes.length) {
    await openNote(notes[0].name);
  } else {
    await createNote("welcome");
    editor.setValue(WELCOME);
    scheduleSave();
    evaluator.update(WELCOME);
  }
}

const WELCOME = `# Squiggle Pad

Write **markdown** freely — it renders as you type. Any line that is valid
*squiggle* shows a live result, and every distribution appears in the bar on
the right.

## Trip budget

- flights and hotel are the big unknowns
- meals are a rough guess

flights = 400 to 600
hotel = 120 * 4
meals = (30 to 60) * 4
total = flights + hotel + meals

> Probably fine if it stays under 1500.
`;

void boot();
