import { verifyEmptyCleanup } from "./empty-cleanup.ts";
import { chooseOption } from "./choose-option.ts";
import { verifySyncSettings } from "./sync-settings.ts";
import { verifySyncSignIn } from "./sync-sign-in.ts";
import { verifyMediaShutdown } from "./media-shutdown.ts";
import { verifyFullSync } from "./full-sync.ts";
import { verifyBackupSettings } from "./backup-settings.ts";
import { createManualCloze } from "./manual-cloze.ts";
import { verifyReviewDrilldown } from "./review-drilldown.ts";
import { verifyClozeSuggestion } from "./cloze-suggestion.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser, type Page } from "playwright-core";
import { root, python } from "@orbit/collection/test-engine";
import { bundleExited, bundleProcesses, stopTestBundle } from "./bundle-processes.ts";

async function until<T>(read: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 35000;
  do {
    const value = await read();
    if (value !== undefined) return value;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for the packaged application.");
}

async function freePort() {
  const socket = createServer().listen(0, "127.0.0.1");
  await new Promise<void>((ready) => socket.once("listening", ready));
  const address = socket.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>((closed) => socket.close(() => closed()));
  return address.port;
}

const directory = await mkdtemp(join(tmpdir(), "orbit-finder-"));
const bundle = join(directory, "Orbit.app");
const profile = join(directory, "Test profile");
const first = join(directory, "First deck.apkg");
const second = join(directory, "Second deck.apkg");
const log = join(directory, "startup.log");
const api = "http://127.0.0.1:";
const original = join(root, "apps/desktop/dist/Orbit.app");
let electron: Browser | undefined;
let workspace: Page | undefined;
try {
  execFileSync("cp", ["-cR", original, bundle]);
  execFileSync(python, [join(root, "apps/desktop/test/fixtures/finder_packages.py"), directory]);
  await writeFile(log, "");
  execFileSync("open", [
    "-n",
    "-a",
    bundle,
    "--env",
    "ORBIT_DATA_DIR=" + profile,
    "--env",
    "PATH=/usr/bin:/bin:/usr/sbin:/sbin",
    "--stderr",
    log,
    first,
    "--args",
    "--remote-debugging-port=0",
  ]);
  const port = await until(
    async () =>
      (await readFile(join(profile, ".electron/DevToolsActivePort"), "utf8").catch(() => "")).split(
        "\n",
      )[0] || undefined,
  );
  // Attach after Launch Services has created and navigated the first window.
  await until(async () => {
    const targets: { url: string }[] = await fetch(api + port + "/json/list").then((r) => r.json());
    return targets.some((target) => target.url.startsWith(api)) ? true : undefined;
  });
  electron = await chromium.connectOverCDP(api + port);
  workspace = electron
    .contexts()[0]
    .pages()
    .find((p) => p.url().startsWith(api));
  assert.ok(workspace, "The packaged workspace must be visible");
  await workspace.getByRole("dialog", { name: "Import deck package" }).waitFor();
  const privateCommands = await workspace.evaluate(async () => {
    const requests = [
      { command: "openPackageFile", input: { path: "/test.apkg" } },
      { command: "importPreparedFile", input: { path: "/test.apkg" } },
      { command: "verifyImportCollection", input: {} },
      { command: "commitPreparedFile", input: { path: "/test.apkg", logPath: "/test.pb" } },
      { command: "quitWorkspace", input: {} },
    ];
    return Promise.all(
      requests.map(async (payload) => {
        const response = await fetch("/api", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + sessionStorage.getItem("orbit-session"),
          },
          body: JSON.stringify(payload),
        });
        return response.status;
      }),
    );
  });
  assert.deepEqual(
    privateCommands,
    [400, 400, 400, 400, 400],
    "Package paths and the engine quit command belong to the desktop process",
  );
  const dialog = workspace.getByRole("dialog");
  await dialog.getByText("First deck.apkg", { exact: true }).waitFor();
  assert.deepEqual(await dialog.locator("dl dd").allTextContents(), ["1", "1", "0", "0"]);
  await workspace.screenshot({
    path: join(directory, "deck-package-dialog.png"),
    scale: "css",
    animations: "disabled",
  });
  execFileSync("open", ["-a", bundle, second]);
  await dialog.getByRole("checkbox", { name: "Include scheduling" }).check();
  await dialog.getByRole("checkbox", { name: "Include deck presets" }).check();
  await dialog.getByRole("checkbox", { name: "Merge note types" }).check();
  await chooseOption(dialog.getByRole("combobox", { name: "Update notes", exact: true }), "1");
  await chooseOption(dialog.getByRole("combobox", { name: "Update note types" }), "2");
  await writeFile(first, "The source was replaced after preview");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await dialog.getByText("Import complete", { exact: true }).waitFor();
  assert.equal(await dialog.getByText("Second deck.apkg").count(), 0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.getByText("Second deck.apkg", { exact: true }).waitFor();
  for (const label of ["Include scheduling", "Include deck presets", "Merge note types"])
    assert.equal(await dialog.getByRole("checkbox", { name: label }).isChecked(), true);
  assert.match(
    await dialog.getByRole("combobox", { name: "Update notes", exact: true }).innerText(),
    /Always/,
  );
  assert.match(
    await dialog.getByRole("combobox", { name: "Update note types" }).innerText(),
    /Never/,
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    await workspace.getByRole("button", { name: "Finder geometry", exact: true }).count(),
    0,
  );
  execFileSync("open", ["-a", bundle, second]);
  await dialog.getByText("Second deck.apkg", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await workspace.getByRole("button", { name: "Finder geometry", exact: true }).waitFor();
  await workspace.getByRole("button", { name: "Backups", exact: true }).click();
  await verifyBackupSettings(workspace, directory);
  await workspace.getByRole("button", { name: "Create backup", exact: true }).click();
  const comparison = workspace.locator(".backup-comparison");
  await comparison.waitFor();
  for (const label of ["notes", "cards"]) {
    assert.deepEqual(
      await comparison.getByRole("row").filter({ hasText: label }).locator("td").allTextContents(),
      ["2", "2", "—"],
    );
  }
  await workspace.screenshot({ path: join(directory, "backup-comparison.png"), scale: "css" });
  const sourceStatus = await workspace.evaluate(async () => {
    const headers = {
      "content-type": "application/json",
      authorization: "Bearer " + sessionStorage.getItem("orbit-session"),
    };
    return (
      await fetch("/api", {
        method: "POST",
        headers,
        body: JSON.stringify({ command: "backupLocation", input: {} }),
      })
    ).status;
  });
  await verifyReviewDrilldown(workspace, directory);
  await workspace.getByRole("button", { name: "Deck library", exact: true }).click();
  await workspace.getByRole("button", { name: "Finder geometry", exact: true }).click();
  await workspace.getByRole("button", { name: "Delete deck", exact: true }).click();
  await workspace.getByText("Cards to delete", { exact: true }).waitFor();
  await workspace.getByRole("button", { name: "Delete deck", exact: true }).click();
  await workspace.getByText("Deleted Finder geometry.", { exact: true }).waitFor();
  await workspace.getByRole("button", { name: "Undo", exact: true }).click();
  await workspace.getByRole("button", { name: "Finder geometry", exact: true }).waitFor();
  assert.equal(sourceStatus, 400, "The renderer cannot resolve an archive's filesystem path");
  await verifyClozeSuggestion(workspace, directory);
  await createManualCloze(workspace);
  execFileSync("open", ["-a", bundle, join(directory, "Cleanup examples.apkg")]);
  await dialog.getByText("Cleanup examples.apkg", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await verifyEmptyCleanup(workspace, directory);
  await workspace.getByRole("button", { name: "Sync", exact: true }).click();
  const mediaLog = workspace.getByRole("button", { name: "Media log" });
  await verifySyncSettings(workspace, directory);
  await verifySyncSignIn(workspace, directory);
  await mediaLog.click();
  const logDialog = workspace.getByRole("dialog", { name: "Media sync log" });
  await logDialog.getByText("No media sync messages in this session.").waitFor();
  assert.equal(await logDialog.getByRole("button", { name: "Stop media sync" }).count(), 0);
  await workspace.keyboard.press("Escape");
  await logDialog.waitFor({ state: "hidden" });
  assert.ok(await mediaLog.evaluate((element) => element === document.activeElement));
  await verifyFullSync(workspace, directory);
  assert.ok(
    bundleProcesses(bundle).every(
      (p) => !/anki_service\.py|QtWebEngine|\/python[0-9.]*(?: |$)/i.test(p.command),
    ),
  );
  await verifyMediaShutdown(
    workspace,
    directory,
    profile,
    async () => {
      const restartPort = await freePort();
      execFileSync("open", [
        "-n",
        "-a",
        bundle,
        "--env",
        "ORBIT_DATA_DIR=" + profile,
        "--args",
        "--remote-debugging-port=" + restartPort,
      ]);
      await until(async () => {
        const targets: { url: string }[] = await fetch(api + restartPort + "/json/list")
          .then((r) => r.json())
          .catch(() => []);
        return targets.some((target) => target.url.startsWith(api)) ? true : undefined;
      });
      electron = await chromium.connectOverCDP(api + restartPort);
      workspace = electron
        .contexts()[0]
        .pages()
        .find((p) => p.url().startsWith(api));
      assert.ok(workspace);
      return workspace;
    },
    () => bundleExited(bundle, 15000),
    (force) => {
      const host = bundleProcesses(bundle).find((p) =>
        p.command.includes("/Orbit.app/Contents/MacOS/Orbit "),
      );
      assert.ok(host);
      if (force) process.kill(host.pid, "SIGKILL");
      else
        execFileSync("osascript", [
          "-l",
          "JavaScript",
          "-e",
          "ObjC.import('AppKit'); if (!$.NSRunningApplication.runningApplicationWithProcessIdentifier(" +
            host.pid +
            ").terminate) throw Error('macOS quit request failed')",
        ]);
    },
  );
  execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
  console.log(
    "Verified Finder imports, backup comparison, relocated signature and process cleanup after normal quit and host loss.",
  );
} catch (error) {
  if (workspace && !workspace.isClosed()) {
    const dialogs = await workspace
      .getByRole("dialog")
      .allTextContents()
      .catch(() => []);
    console.error("Packaged workspace dialogs at failure:", dialogs);
    await workspace
      .screenshot({ path: join(directory, "failure.png"), timeout: 3000 })
      .catch(() => {});
  }
  throw error;
} finally {
  if (electron?.isConnected() && workspace && !workspace.isClosed())
    await workspace.evaluate(() => setTimeout(() => window.close(), 0)).catch(() => {});
  if (electron?.isConnected() && !workspace) {
    await electron
      .newBrowserCDPSession()
      .then((session) => session.send("Browser.close"))
      .catch(() => {});
  }
  await electron?.close().catch(() => {});
  await stopTestBundle(bundle);
  await rm(bundle, { recursive: true, force: true });
}
