import tailwind from "@tailwindcss/vite";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwind(),
    {
      name: "local-startup-error-assets",
      transformIndexHtml: {
        order: "post",
        handler(html, context) {
          return context.path === "/desktop-error.html"
            ? html.replace(/(src|href)="\/(?!\/)/g, '$1="./')
            : html;
        },
      },
    },
  ],
  build: {
    assetsInlineLimit: 300000,
    rolldownOptions: {
      input: { app: "index.html", "desktop-error": "desktop-error.html" },
      output: {
        entryFileNames: "[name].js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css")) ? "style.css" : "[name][extname]",
      },
    },
  },
});
