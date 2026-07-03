import { defineConfig } from "vite";

// publicDir points at the repo-level assets/ folder: everything the slicer
// exports (symbols, ui, backgrounds, asset_manifest.json) is served from /
// in dev and copied into dist/ on build.
export default defineConfig({
  publicDir: "../assets",
  // relative asset URLs: Stake Engine serves uploaded frontends from a
  // subpath/CDN, so the bundle must not assume it lives at the site root
  base: "./",
  server: {
    fs: { allow: [".."] },
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    target: "es2022",
  },
});
