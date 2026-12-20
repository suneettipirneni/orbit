import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

// HTTPS is served entirely by Electron's local protocol handler: no external transmission.
const directory = await mkdtemp(join(tmpdir(), "orbit-network-runtime-"));
try {
  const profile = join(directory, "User 1");
  const core = openCollection(join(profile, "collection.anki2"), { create: true });
  try {
    const note = core.invoke<{ fields: string[] }>(
      "NewNote",
      core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }),
    );
    note.fields = ["Network policy fixture", "Answer"];
    core.invoke("AddNote", { deckId: 1, note });
    core.invoke("SetConfigString", {
      key: "CARD_STATE_CUSTOMIZER",
      value:
        'const result = await fetch("https://api.example.test/rules").then(response => response.json()); states.easy.normal.review.scheduledDays = result.days;',
    });
  } finally {
    core.close();
  }
  const policy = join(profile, "orbit-card-network.json");
  await writeFile(policy, JSON.stringify({ domains: ["api.example.test"] }));
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await app.evaluate(({ session }) => {
      session.defaultSession.protocol.handle(
        "https",
        () =>
          new Response(JSON.stringify({ days: 19 }), {
            headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
          }),
      );
    });
    await page.getByRole("button", { name: "Default", exact: true }).click();
    const [review] = await Promise.all([
      waitForReviewer(app),
      page.getByRole("button", { name: "Study deck", exact: true }).click(),
    ]);
    review.setDefaultTimeout(15000);
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    assert.match(await review.getByRole("button", { name: "Easy", exact: true }).innerText(), /19/);
    const card = review.frames().find((frame) => frame.url().includes(".orbit-frame"))!;
    assert.ok(card);
    const fetchResult = (url: string) =>
      card.evaluate(async (url) => {
        try {
          return await fetch(url).then((response) => response.status);
        } catch {
          return "blocked";
        }
      }, url);
    assert.equal(await fetchResult("https://api.example.test/allowed"), 200);
    assert.equal(await fetchResult("https://other.example.test/denied"), "blocked");
    await writeFile(policy, JSON.stringify({ domains: [] }));
    assert.equal(await fetchResult("https://api.example.test/revoked"), "blocked");
    console.log(
      "Packaged card HTTPS: local mocked scheduler response, exact-host denial and live revocation passed.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
