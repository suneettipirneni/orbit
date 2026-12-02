import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Page } from "playwright-core";

export async function verifyMnemosyneTransfer(
  page: Page,
  directory: string,
  choose: (file: string) => Promise<void>,
) {
  const path = join(directory, "Geography.db");
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      create table global_variables (key, value);
      insert into global_variables values ('version', '3');
      create table facts (_id);
      insert into facts values (1);
      create table data_for_fact (_fact_id, key, value);
      insert into data_for_fact values (1, 'f', 'Capital of Iceland?'), (1, 'b', 'Reykjavík');
      create table cards (_fact_id, fact_view_id, tags, next_rep, last_rep, easiness, acq_reps, ret_reps, lapses);
    `);
    const fact = db.prepare("insert into facts values (?)");
    const field = db.prepare("insert into data_for_fact values (?, ?, ?)");
    for (let id = 2; id <= 23; id++) {
      fact.run(id);
      field.run(id, "f", "Study location " + id);
      field.run(id, "b", "Route " + id);
    }
    await choose(path);
    const importButton = page.getByRole("button", { name: "Import", exact: true });
    await importButton.click();
    const preview = page.getByRole("dialog", { name: "Import Mnemosyne database" });
    await preview.getByText("Geography.db", { exact: true }).waitFor();
    await preview.getByText(/^Import into .+/).waitFor();
    assert.deepEqual(await preview.locator("dl dd").allTextContents(), ["23"]);
    await preview.getByRole("button", { name: "Cancel" }).click();
    await importButton.click();
    await preview.waitFor();
    db.exec("update data_for_fact set value='Changed after preview' where key='b'");
    await preview.getByRole("button", { name: "Import", exact: true }).click();
    const result = page.getByRole("dialog", { name: "Import complete" });
    await result.getByRole("button", { name: /^Added\s*23$/ }).click();
    await result.getByText("Capital of Iceland? · Reykjavík", { exact: true }).waitFor();
    const rows = result.locator(".import-result ol li");
    const first = await rows.allTextContents();
    assert.equal(first.length, 20);
    await result.getByRole("button", { name: "Next Added results" }).click();
    await result.getByText("21–23 of 23", { exact: true }).waitFor();
    const second = await rows.allTextContents();
    assert.equal(second.length, 3);
    assert.equal(new Set([...first, ...second]).size, 23);
    await page.screenshot({ path: join(directory, "import-results.png"), scale: "css" });
    await result.getByRole("button", { name: "Previous Added results" }).click();
    await result.getByText("1–20 of 23", { exact: true }).waitFor();
    assert.deepEqual(await rows.allTextContents(), first);
    await result.getByRole("button", { name: "Close" }).click();
    return first.length + second.length;
  } finally {
    db.close();
  }
}
