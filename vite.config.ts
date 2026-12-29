import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  publicDir: "web",
  build: {
    outDir: "web",
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: false,
    lib: {
      entry: resolve(__dirname, "src/cyber/main.ts"),
      formats: ["es"],
      fileName: () => "cyber.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
