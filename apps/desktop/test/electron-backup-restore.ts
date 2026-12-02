import assert from "node:assert/strict";
import { copyFile, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { inspectAnkiPackage } from "@orbit/anki-renderer/node";

export async function verifyBackupRestore(
  page: Page,
  profile: string,
  runtime: ElectronApplication,
  importedNotes: number,
) {
  const folder = join(profile, "backups");
  const [name] = (await readdir(folder))
    .filter((file) => file.endsWith(".colpkg"))
    .sort()
    .reverse();
  const original = join(folder, name);
  const expected = await inspectAnkiPackage(original);
  assert.equal(expected.mediaFiles, 0);
  const staleName = "Changed after confirmation.colpkg";
  await copyFile(original, join(folder, staleName));
  await page.getByRole("button", { name: "Backups", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search backups" });
  const restore = page.getByRole("button", { name: "Restore backup…" });
  const prompt = page.getByRole("dialog", { name: "Restore backup?" });
  await search.fill(staleName);
  await restore.click();
  await prompt.waitFor();
  await writeFile(join(folder, staleName), "replaced outside Orbit");
  await prompt.getByRole("button", { name: "Restore backup" }).click();
  await page.getByText(/This backup is no longer available/).waitFor();
  assert.ok(!(await readdir(profile)).some((entry) => entry.startsWith(".orbit-restore-")));

  await search.fill(name);
  await runtime.evaluate(({ shell }) => {
    shell.openPath = async (path) => "Folder requested: " + path;
  });
  await page.getByRole("button", { name: "Open folder" }).click();
  const notice = await page
    .getByRole("alert")
    .filter({ hasText: "Folder requested: " })
    .innerText();
  assert.equal(await realpath(notice.slice("Folder requested: ".length)), await realpath(folder));
  const notes = page
    .locator(".backup-comparison")
    .getByRole("row")
    .filter({ hasText: "Notes" })
    .locator("td");
  await restore.click();
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await prompt.waitFor({ state: "hidden" });
  await notes.first().waitFor();
  assert.deepEqual(await notes.allTextContents(), [
    String(expected.counts.notes + importedNotes),
    String(expected.counts.notes),
    importedNotes ? (-importedNotes).toLocaleString() : "—",
  ]);
  await restore.click();
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    prompt.getByRole("button", { name: "Restore backup" }).click(),
  ]);
  await page.getByRole("heading", { name: "Study queue" }).waitFor();
  await page.getByRole("button", { name: "Backups", exact: true }).click();
  await search.fill(name);
  await notes.first().waitFor();
  assert.deepEqual(await notes.allTextContents(), [
    String(expected.counts.notes),
    String(expected.counts.notes),
    "—",
  ]);
  assert.equal(
    await readFile(join(profile, "collection.media", "local.txt"), "utf8"),
    "local only",
  );
}
