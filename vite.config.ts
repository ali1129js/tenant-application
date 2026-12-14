/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the site under /tenant-application/ (APF-11). The step is in the query string
// (?step=income), so a reload always asks Pages for the same index.html and needs no 404 fallback.
export default defineConfig({
  base: "/tenant-application/",
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
