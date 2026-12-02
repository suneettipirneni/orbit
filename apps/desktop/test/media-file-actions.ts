import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyMediaFileActions(
  page: Page,
  directory: string,
  media: string,
  choose: (path: string) => Promise<void>,
) {
  const original = join(directory, "Observation.txt");
  const revised = join(directory, "Revision.TXT");
  await writeFile(original, "The first observation.");
  await writeFile(revised, "The revised observation.");
  await choose(original);
  await page.getByRole("button", { name: "Add file…", exact: true }).click();
  const preview = page.getByRole("region", { name: "File preview" });
  await preview.getByText("The first observation.", { exact: true }).waitFor();
  const stored = (await readdir(media)).find((name) => name.toLowerCase() === "observation.txt");
  assert.ok(stored);
  await choose(revised);
  await page.getByRole("button", { name: "Replace file…", exact: true }).click();
  await preview.getByText("The revised observation.", { exact: true }).waitFor();
  await page.getByText("0 notes · 0 cards", { exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "media-replacement.png") });
  assert.equal(await readFile(join(media, stored), "utf8"), "The revised observation.");
  assert.ok(!(await readdir(media)).some((name) => name.toLowerCase() === "revision.txt"));
}
