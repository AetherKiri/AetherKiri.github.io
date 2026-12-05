import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: "github-pages",
  publicDir: "../public",
  plugins: [react()],
  build: {
    outDir: "../dist-pages",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: page("./github-pages/index.html"),
        qq: page("./github-pages/qq/index.html"),
        download: page("./github-pages/download/index.html"),
        patch: page("./github-pages/patch/index.html"),
        forms: page("./github-pages/forms/index.html"),
      },
    },
  },
});
