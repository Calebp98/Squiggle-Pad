// Thin fetch wrappers over the note file API served by server.mjs.
export interface NoteMeta {
  name: string;
  mtime: number;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export async function listNotes(): Promise<NoteMeta[]> {
  return json(await fetch("/api/notes"));
}

export async function readNote(name: string): Promise<string> {
  const { content } = await json<{ content: string }>(
    await fetch(`/api/notes/${encodeURIComponent(name)}`)
  );
  return content;
}

export async function writeNote(name: string, content: string): Promise<void> {
  const res = await fetch(`/api/notes/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) throw new Error(`Save failed: ${res.status}`);
}

export async function deleteNote(name: string): Promise<void> {
  const res = await fetch(`/api/notes/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
}
