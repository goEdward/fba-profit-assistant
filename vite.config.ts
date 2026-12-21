import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: {
    // Preserve unrelated files if dist points at an external installation.
    emptyOutDir: false,
    target: "chrome116",
    rollupOptions: {
      input: { panel: "index.html", background: "src/background/index.ts" },
      output: { entryFileNames: "[name].js" },
    },
  },
});
