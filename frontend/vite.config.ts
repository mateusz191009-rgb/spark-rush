import { defineConfig } from "vite";

// publicDir points at the repo-level assets/ folder: everything the slicer
// exports (symbols, ui, backgrounds, asset_manifest.json) is served from /
// in dev and copied into dist/ on build.
export default defineConfig({
  publicDir: "../assets",
  server: {
    fs: { allow: [".."] },
  },
  build: {
    outDir: "dist",
    target: "es2022",
  },
});
