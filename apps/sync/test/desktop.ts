import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packaged = process.env.ORBIT_TEST_PACKAGED;
export const desktopEnabled = Boolean(packaged || process.env.ORBIT_TEST_ELECTRON);

// Both builds exercise the same UI with an isolated profile. Only the
// development executable needs the workspace entry point. A packaged
// check must fail if it accidentally runs code from the checkout.
export async function launchDesktop(directory: string) {
  const { _electron } = await import("playwright-core");
  const desktop = fileURLToPath(new URL("../../desktop/", import.meta.url));
  const app = await _electron.launch({
    executablePath:
      packaged ??
      process.env.ORBIT_TEST_ELECTRON ??
      (createRequire(join(desktop, "package.json"))("electron") as string),
    args: packaged ? [] : [desktop],
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
    timeout: 20000,
  });
  if (packaged) {
    try {
      const path = await app.evaluate(({ app }) => app.isPackaged && app.getAppPath());
      assert.equal(path, resolve(dirname(packaged), "../Resources/app"));
    } catch (error) {
      await app.close();
      throw error;
    }
  }
  return app;
}
