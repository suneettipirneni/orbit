import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  root: "accounts",
  plugins: [tailwind()],
  resolve: { dedupe: ["react", "react-dom"] },
  build: {
    outDir: "../dist/accounts",
    emptyOutDir: true,
    assetsInlineLimit: 150000,
    rolldownOptions: {
      checks: { moduleLevelDirective: false },
      output: { entryFileNames: "account.js", assetFileNames: "account[extname]" },
    },
  },
});
