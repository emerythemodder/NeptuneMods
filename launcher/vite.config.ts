import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The window loads dist/index.html from disk, so paths must be relative.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  // Electron ships a current Chromium, so modern syntax (like top-level await) is fine.
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // index.html is the app; bubbles.html is the transparent desktop-bubbles overlay window
    rollupOptions: { input: { main: "index.html", bubbles: "bubbles.html" } },
  },
});
