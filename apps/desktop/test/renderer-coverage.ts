import { _electron } from "playwright-core";
import { createRequire } from "node:module";
import { join } from "node:path";
import { root } from "@orbit/collection";
export { rendererCoverage } from "../../../scripts/coverage/renderer.ts";

// Load the profiler before the desktop entry only for an unpackaged test app.
export const electronEntry = join(
  root,
  "apps/desktop",
  process.env.ORBIT_COVERAGE ? "test/coverage-main.mjs" : "",
);

// Packaging checks still launch the installed bundle by default. Coverage
// needs a source entry so the main process can start its profiler on boot.
export const desktopLaunch = process.env.ORBIT_COVERAGE
  ? { executablePath: createRequire(import.meta.url)("electron"), args: [electronEntry] }
  : { executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit") };

export function launchDesktop(directory: string) {
  return _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory },
  });
}
