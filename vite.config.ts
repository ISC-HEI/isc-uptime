import { defineConfig } from "vite";

// Relative base so the same build works at isc-hei.github.io/<repo>/ and on a custom domain.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    // No content hash on the entry script and stylesheet. The snapshot is bundled, so a hashed
    // name changed at every scheduled deploy; GitHub Pages then deleted the previous file while
    // browsers still held index.html (max-age=600) pointing at it: 404 on the script, empty page.
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: (asset) =>
          asset.names?.some((n) => n.endsWith(".css")) ? "assets/[name][extname]" : "assets/[name]-[hash][extname]",
      },
    },
  },
});
