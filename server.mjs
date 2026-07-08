// Zero-dependency Node server: a small JSON API for notes stored as .md files,
// plus static serving of the built app in dist/.
import { createServer } from "node:http";
import { readFile, readdir, stat, writeFile, unlink, mkdir } from "node:fs/promises";
import { join, extname, resolve, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const NOTES_DIR = join(ROOT, "notes");
const DIST_DIR = join(ROOT, "dist");
const PORT = process.env.PORT || 3210;

const NAME_RE = /^[A-Za-z0-9 _-]{1,64}$/;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".map": "application/json; charset=utf-8",
};

await mkdir(NOTES_DIR, { recursive: true });

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf-8");
}

// Resolve a note name to an absolute path, refusing anything outside NOTES_DIR.
function notePath(name) {
  if (!NAME_RE.test(name)) return null;
  const p = normalize(join(NOTES_DIR, `${name}.md`));
  if (!resolve(p).startsWith(resolve(NOTES_DIR))) return null;
  return p;
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["api","notes",name?]
  const rawName = parts[2] ? decodeURIComponent(parts[2]) : null;

  // GET /api/notes -> list
  if (req.method === "GET" && parts.length === 2) {
    const entries = await readdir(NOTES_DIR);
    const notes = [];
    for (const file of entries) {
      if (extname(file) !== ".md") continue;
      const s = await stat(join(NOTES_DIR, file));
      notes.push({ name: file.replace(/\.md$/, ""), mtime: s.mtimeMs });
    }
    return sendJson(res, 200, notes);
  }

  if (!rawName) return sendJson(res, 404, { error: "not found" });
  const path = notePath(rawName);
  if (!path) return sendJson(res, 400, { error: "invalid name" });

  if (req.method === "GET") {
    try {
      const content = await readFile(path, "utf-8");
      return sendJson(res, 200, { name: rawName, content });
    } catch {
      return sendJson(res, 404, { error: "not found" });
    }
  }

  if (req.method === "PUT") {
    const body = await readBody(req);
    let content = "";
    try {
      content = JSON.parse(body).content ?? "";
    } catch {
      return sendJson(res, 400, { error: "invalid body" });
    }
    await writeFile(path, content, "utf-8");
    return sendJson(res, 200, { name: rawName, ok: true });
  }

  if (req.method === "DELETE") {
    try {
      await unlink(path);
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 404, { error: "not found" });
    }
  }

  return sendJson(res, 405, { error: "method not allowed" });
}

async function serveStatic(res, pathname) {
  // Resolve within dist/, falling back to index.html for client routes.
  let rel = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  let filePath = join(DIST_DIR, rel);
  if (!resolve(filePath).startsWith(resolve(DIST_DIR))) filePath = join(DIST_DIR, "index.html");

  try {
    const s = await stat(filePath);
    if (s.isDirectory()) filePath = join(filePath, "index.html");
  } catch {
    filePath = join(DIST_DIR, "index.html");
  }

  try {
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found. Run `npm run build` first.");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(res, url.pathname);
    }
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: "server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Squiggle Pad server on http://localhost:${PORT}`);
  console.log(`Notes directory: ${NOTES_DIR}`);
});
