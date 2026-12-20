import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import { verifyStudyPreferences } from "./study-preferences.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

function processes() {
  return execFileSync("ps", ["-ww", "-axo", "pid=,ppid=,command="], { encoding: "utf8" })
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
      return match ? [{ pid: Number(match[1]), parent: Number(match[2]), command: match[3] }] : [];
    });
}

function descendants(pid: number) {
  const rows = processes();
  const ids = new Set([pid]);
  for (const id of ids) for (const row of rows) if (row.parent === id) ids.add(row.pid);
  return rows.filter((row) => ids.has(row.pid));
}

const base = await mkdtemp(join(tmpdir(), "orbit-packaged-study-"));
const path = join(base, "User 1", "collection.anki2");
try {
  const collection = await openAnkiCollection(path, { create: true });
  try {
    const basic = (await collection.noteTypes()).find((type) => type.name === "Basic");
    assert.ok(basic);
    const deckId = await collection.createDeck("Runtime verification");
    await collection.addNote({
      noteTypeId: basic.id,
      deckId,
      fields: { Front: "Which planet has rings?", Back: "Saturn" },
    });
  } finally {
    await collection.close();
  }
  const runtime = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: base, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" } as Record<
      string,
      string
    >,
  });
  let observed: ReturnType<typeof descendants> = [];
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await verifyStudyPreferences(page);
    await page.getByRole("button", { name: "Runtime verification", exact: true }).click();
    await page.getByRole("button", { name: "Pin deck", exact: true }).waitFor();
    const study = page.getByRole("button", { name: "Study deck", exact: true });
    await study.waitFor();
    const [review] = await Promise.all([waitForReviewer(runtime), study.click()]);
    await review.waitForURL((url) => url.pathname === "/study-review");
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    await review
      .frameLocator('iframe[title="Study card"]:not([inert] *)')
      .locator("#qa")
      .filter({ hasText: "Saturn" })
      .waitFor();
    await review.getByRole("button", { name: "Edit note", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit note", exact: true });
    await editor
      .getByRole("textbox", { name: "Back", exact: true })
      .fill("Saturn has visible rings.");
    await editor.getByRole("button", { name: "Save changes", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    await review
      .frameLocator('iframe[title="Study card"]:not([inert] *)')
      .locator("#qa")
      .filter({ hasText: "Saturn has visible rings." })
      .waitFor();
    observed = descendants(runtime.process().pid!);
    assert.ok(observed.length > 1);
    assert.deepEqual(
      observed.filter((row) =>
        /python(?:\d+(?:\.\d+)*)?(?:[ /]|$)|QtWebEngine|anki_service\.py/i.test(row.command),
      ),
      [],
    );
    const [summary] = await Promise.all([
      runtime.waitForEvent("window", { timeout: 20_000 }),
      review.getByRole("button", { name: /^Easy/ }).click(),
    ]);
    await summary.getByRole("heading", { name: "Session complete" }).waitFor();
    await summary.locator(".orbit-planet[data-celebrate]").waitFor();
    await summary.emulateMedia({ reducedMotion: "reduce", colorScheme: null });
    assert.equal(
      await summary
        .locator(".planet-body")
        .evaluate((node) => getComputedStyle(node).animationName),
      "none",
    );
    await page.locator('.study-days [data-active] [aria-current="date"]').waitFor();
    assert.equal(await page.locator(".study-days time").count(), 7);
  } finally {
    await runtime.close();
  }
  const remaining = () =>
    processes().filter((p) => observed.some((o) => p.pid === o.pid && p.command === o.command));
  for (let i = 0; i < 40 && remaining().length; i++) await delay(100);
  assert.deepEqual(remaining(), []);
  using db = new DatabaseSync(path, { readOnly: true });
  assert.deepEqual(
    db
      .prepare("SELECT ease FROM revlog")
      .all()
      .map((row) => row.ease),
    [4],
  );
  console.log(
    "Packaged Electron reviewer persisted an Easy rating. No Python or Qt process was present, and the test app exited.",
  );
} finally {
  await rm(base, { recursive: true, force: true });
}
