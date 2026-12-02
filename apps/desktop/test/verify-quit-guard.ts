import assert from "node:assert/strict";
import type { ElectronApplication, Page } from "playwright-core";

export async function verifyQuitGuard(page: Page, app: ElectronApplication, label: string) {
  const child = app.process();
  await app.evaluate(({ app }) => app.quit());
  const prompt = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
  await prompt.getByText(label + " has unsaved changes.", { exact: false }).waitFor();
  await prompt.getByRole("button", { name: "Keep editing", exact: true }).click();
  await prompt.waitFor({ state: "hidden" });
  assert.equal(child.exitCode, null);
}
