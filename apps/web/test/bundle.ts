// Build a test-only browser entry with the web app's React installation.
// Keep the fixture out of the desktop and web shipping bundles. The
// caller loads this script into a blank, disposable Chrome page.
import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";
import { build } from "vite";
import { fileURLToPath } from "node:url";

export async function bundle(entry: string, compileReact = false) {
  const result = await build({
    configFile: false,
    plugins: compileReact ? [babel({ presets: [reactCompilerPreset()] })] : [],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    root: fileURLToPath(new URL("../", import.meta.url)),
    resolve: { dedupe: ["react", "react-dom"] },
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL(entry, import.meta.url)),
        name: "OrbitProbe",
        formats: ["iife"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw Error("Expected a browser test bundle");
  return output.output[0].code;
}
