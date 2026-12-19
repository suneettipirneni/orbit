import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { keyFile, stageUpdate } from "../src/updates/install.ts";
import { manifest, archive } from "../src/updates/release.ts";

const dist = join(import.meta.dirname, "../dist");
const base = await mkdtemp(join(tmpdir(), "orbit-upgrade-"));
const bundle = join(base, "Orbit.app");
const release = JSON.parse(await readFile(join(dist, manifest), "utf8"));
const { version } = release;
const executablePath = join(bundle, "Contents/MacOS/Orbit");
const env = { ...process.env, ORBIT_DATA_DIR: join(base, "profile") } as Record<string, string>;
delete env.ORBIT_UPDATE_PRIVATE_KEY;
try {
  execFileSync("ditto", [join(dist, "Orbit.app"), bundle]);
  const file = join(bundle, "Contents/Resources/app/package.json");
  await writeFile(
    file,
    JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), version: "0.0.0" }),
  );
  execFileSync("plutil", [
    "-replace",
    "CFBundleShortVersionString",
    "-string",
    "0.0.0",
    join(bundle, "Contents/Info.plist"),
  ]);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
  // An immediate relaunch error must restore the original signed bundle.
  const cache = join(base, "profile/.electron/updates");
  const key = await readFile(join(bundle, "Contents/Resources", keyFile), "utf8");
  const install = await stageUpdate(
    bundle,
    cache,
    release,
    key,
    () => {},
    async () => new Response(await readFile(join(dist, archive))),
  );
  await assert.rejects(
    install(() => {
      throw Error("relaunch failed");
    }),
    /relaunch failed/,
  );
  assert.equal(JSON.parse(await readFile(file, "utf8")).version, "0.0.0");
  await rm(cache, { recursive: true, force: true });
  const runtime = await _electron.launch({ executablePath, env });
  try {
    runtime.process().stderr?.on("data", (data) => console.log(String(data)));
    const page = await runtime.firstWindow();
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    const label = await runtime.evaluate(
      ({ Menu, app, dialog }, { dist, base }) => {
        const fs = process.getBuiltinModule("fs")!;
        globalThis.fetch = async (url) =>
          new Response(fs.readFileSync(dist + "/" + String(url).split("/").pop()));
        // Playwright owns the second launch so it can close the disposable profile.
        app.relaunch = () => fs.writeFileSync(base + "/relaunch", "requested");
        dialog.showMessageBox = async (...args: unknown[]) => {
          console.error("Dialog", args.at(-1));
          return { response: 0, checkboxChecked: false };
        };
        const item = Menu.getApplicationMenu()!.items[0].submenu!.items.find(
          (i) => i.label === "Check for Updates…",
        );
        if (!item) throw Error("Update menu missing");
        item.click();
        return item.label;
      },
      { dist, base },
    );
    assert.match(label, /Checking/);
    const button = page.getByRole("button", { name: "Restart to update Orbit to " + version });
    await button.waitFor({ timeout: 60000 });
    assert.equal(
      await runtime.evaluate(
        ({ Menu }) => Menu.getApplicationMenu()!.items[0].submenu!.items[1].label,
      ),
      "Restart to Update to " + version,
    );
    const closed = runtime.waitForEvent("close", { timeout: 30000 });
    await button.click();
    await closed;
  } finally {
    await runtime.close().catch(() => {});
  }
  assert.equal(await readFile(join(base, "relaunch"), "utf8"), "requested");
  execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
  const updated = await _electron.launch({ executablePath, env });
  try {
    assert.equal(await updated.evaluate(({ app }) => app.getVersion()), version);
    await (
      await updated.firstWindow()
    )
      .getByRole("heading", { name: "Study queue", exact: true })
      .waitFor();
  } finally {
    await updated.close();
  }
  console.log("Orbit upgraded to", version);
} finally {
  await rm(base, { recursive: true, force: true });
}
