// Redirect only the test process's Node addon. The desktop build and the
// package cache must never pick up an instrumented native library.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const addon = new URL("../../packages/anki-core/dist/orbit-anki.node", import.meta.url);
const instrumented = pathToFileURL(process.env.ORBIT_COVERAGE_ADDON);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    return resolved.url === addon.href ? { ...resolved, url: instrumented.href } : resolved;
  },
});
