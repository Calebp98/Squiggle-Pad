// The note list: renders saved notes, highlights the active one, and exposes
// select / create / delete callbacks. Purely presentational — persistence and
// state live in main.ts.
import type { NoteMeta } from "./api";

export interface SidebarCallbacks {
  onSelect: (name: string) => void;
  onCreate: (name: string) => void;
  onDelete: (name: string) => void;
}

export class Sidebar {
  private readonly listEl: HTMLUListElement;
  private notes: NoteMeta[] = [];
  private active: string | null = null;

  constructor(root: HTMLElement, private readonly cb: SidebarCallbacks) {
    root.classList.add("sidebar");
    root.innerHTML = `
      <div class="sidebar-header">
        <span class="sidebar-title">SQUIGGLE PAD</span>
        <button class="sidebar-new" title="New note">+</button>
      </div>
      <ul class="note-list"></ul>
    `;
    this.listEl = root.querySelector(".note-list")!;
    root.querySelector(".sidebar-new")!.addEventListener("click", () => this.create());
  }

  private create(): void {
    const name = prompt("Note name:");
    if (name && name.trim()) this.cb.onCreate(name.trim());
  }

  setActive(name: string | null): void {
    this.active = name;
    this.render();
  }

  setNotes(notes: NoteMeta[]): void {
    this.notes = [...notes].sort((a, b) => b.mtime - a.mtime);
    this.render();
  }

  private render(): void {
    this.listEl.replaceChildren(
      ...this.notes.map((note) => {
        const li = document.createElement("li");
        li.className = "note-item" + (note.name === this.active ? " active" : "");

        const name = document.createElement("button");
        name.className = "note-name";
        name.textContent = note.name;
        name.addEventListener("click", () => this.cb.onSelect(note.name));

        const del = document.createElement("button");
        del.className = "note-delete";
        del.textContent = "×";
        del.title = "Delete note";
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          if (confirm(`Delete "${note.name}"?`)) this.cb.onDelete(note.name);
        });

        li.append(name, del);
        return li;
      })
    );
  }
}
