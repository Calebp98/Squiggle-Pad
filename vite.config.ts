import { defineConfig } from "vite";

// Dev: Vite serves the app and proxies the note file API to server.mjs.
// Prod: `vite build` emits dist/, which server.mjs serves directly.
export default defineConfig({
  server: {
    proxy: {
      "/api": "http://localhost:3210",
    },
  },
  build: {
    target: "es2020",
  },
});
