import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { limitCommands } from "../../../packages/collection/src/native/decks/limits.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-limit-policies-ui-"));
try {
  await mkdir(join(profile, "User 1"));
  const database = join(profile, "User 1", "collection.anki2");
  let child: number;
  {
    using core = openCollection(database, { create: true });
    const deck = core.invoke<{ name: string }>("NewDeck");
    deck.name = "Astronomy";
    child = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
    const ntid = core
      .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
      .entries.find((n) => n.name === "Basic")!.id;
    for (const deckId of [1, child]) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [`Question for ${deckId}`, "Answer"];
      core.invoke("AddNote", { note, deckId });
    }
    const api = limitCommands(core),
      v = api.deckLimits({ deckId: 1 });
    api.saveDeckLimits({
      ticket: v.ticket,
      overrides: v.overrides,
      policy: { newCardsIgnoreReviewLimit: false, applyAllParentLimits: false },
    });
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    const win = await app.browserWindow(page);
    await win.evaluate((w) => w.setContentSize(1360, 800));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const ignore = page.getByRole("switch", { name: "New cards ignore review limit", exact: true });
    const parents = page.getByRole("switch", { name: "Limits start from top", exact: true });
    await button("Default").click();
    await button("Daily limits").click();
    await ignore.waitFor();
    const newLimit = page.getByRole("textbox", {
      name: "Today only new cards per day",
      exact: true,
    });
    const reviewLimit = page.getByRole("textbox", {
      name: "Today only reviews per day",
      exact: true,
    });
    await newLimit.fill("30");
    await reviewLimit.fill("299");
    const advice = page.getByText(/Today only: 30 new cards per day can build toward roughly 300/);
    await advice.waitFor();
    assert.ok((await reviewLimit.getAttribute("aria-describedby"))?.includes("limit-load-advice"));
    await reviewLimit.fill("300");
    await advice.waitFor({ state: "hidden" });
    await newLimit.fill("");
    await reviewLimit.fill("");
    assert.equal(await ignore.isChecked(), false);
    await ignore.check();
    await parents.check();
    await page
      .getByRole("status")
      .filter({ hasText: "Updates collection rules for all decks." })
      .waitFor();
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    if (out) {
      await mkdir(out, { recursive: true });
      await parents.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: join(out, "collection-limit-rules.png"),
        animations: "disabled",
        scale: "css",
      });
    }
    await button("Save limits").click();
    await ignore.waitFor({ state: "hidden" });
    await button("Astronomy").click();
    await button("Daily limits").click();
    await ignore.waitFor();
    assert.equal(await ignore.isChecked(), true);
    assert.equal(await parents.isChecked(), true);
    assert.equal(await button("Save limits").isDisabled(), true);
    await parents.uncheck();
    await button("Cancel").click();
    await button("Daily limits").click();
    await parents.waitFor();
    assert.equal(await parents.isChecked(), true);
  } finally {
    await app.close();
  }
  using core = openCollection(database);
  const api = limitCommands(core);
  for (const deckId of [1, child])
    assert.deepEqual(api.deckLimits({ deckId }).policy, {
      newCardsIgnoreReviewLimit: true,
      applyAllParentLimits: true,
    });
  console.log(
    "Collection-wide rules save, apply across decks, cancel cleanly, and persist after app exit.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
