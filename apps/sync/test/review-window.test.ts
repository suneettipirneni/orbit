import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { waitForReviewer } from "../../desktop/test/wait-for-reviewer.ts";
import { fixture, grade } from "./fixture.ts";

// Use Electron's real utility process and event channel. A manual DOM
// refresh would miss failures between the collection owner and reviewer.
const executablePath = process.env.ORBIT_TEST_ELECTRON;
test(
  "sync holds a revealed answer until the student accepts the new queue",
  { skip: !executablePath, timeout: 60000 },
  async (t) => {
    const { updateTemplates } =
      await import("../../../packages/anki-renderer/src/node/collection/notetypes.ts");
    const { _electron } = await import("playwright-core");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
    const push = async () => {
      const sent = await peer.step(false, AbortSignal.timeout(5000));
      assert.equal(sent.pending, 0);
    };
    const app = await _electron.launch({
      executablePath,
      args: [fileURLToPath(new URL("../../desktop", import.meta.url))],
      env: { ...process.env, ORBIT_DATA_DIR: dirname(mac) } as Record<string, string>,
      timeout: 15000,
    });
    cleanup.push(() => app.close());
    const workspace = await app.firstWindow();
    workspace.setDefaultTimeout(10000);
    await workspace.getByRole("button", { name: "Default", exact: true }).click();
    await workspace.getByRole("button", { name: "Study deck", exact: true }).click();
    const review = await waitForReviewer(app);
    review.setDefaultTimeout(8000);
    const frame = review.frameLocator('iframe[title="Study card"]');
    const button = (name: string) => review.getByRole("button", { name, exact: true });
    await button("Show answer").click();
    const original = frame.getByText("The Sun", { exact: true });
    await original.waitFor();
    const reads: string[] = [];
    review.on("request", (req) => {
      if (req.url().endsWith("/api")) reads.push(req.postDataJSON().command);
    });
    const started = await original.elementHandle();
    const edit = (offset: number, answer: string) => {
      const [[nid]] = peer.db.query("SELECT nid FROM cards ORDER BY due LIMIT 1 OFFSET ?", [
        offset,
      ]);
      const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
      note.fields[1] = answer;
      peer.db.invoke("UpdateNotes", { notes: [note] });
    };
    // Wait for the real owner to apply the peer edit. The workspace
    // still receives its update, but the reader should do no work.
    const applied = workspace.waitForResponse(async (r) => {
      if (!r.url().endsWith("/api") || r.request().postDataJSON().command !== "orbitSyncStep")
        return false;
      const page = await r.json();
      return page?.changed && page.reviewChanged === false;
    });
    edit(1, "Jupiter, the gas giant");
    await push();
    await applied;
    await button("Good").waitFor();
    edit(0, "Our Sun");
    await push();
    await button("Show updated card").waitFor();
    assert(await started?.evaluate((el) => el.isConnected));
    assert.equal(await button("Good").count(), 0);
    await review.keyboard.press("3");
    await review.keyboard.press("Space");
    assert(!reads.includes("gradeStudyCard"));
    assert(!reads.includes("templateFrame") && !reads.includes("previewFace"), reads.join(", "));
    assert.equal(reads.filter((name) => name === "studyQueue").length, 1);
    // Pause the local face read beyond the preload budget. Another sync
    // should leave that read attached to the same mounted question.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await review.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "previewFace") await gate;
      await route.continue();
    });
    try {
      await button("Show updated card").click();
      await review.getByLabel("Loading card").waitFor();
      const refresh = review.waitForResponse(
        (r) => r.url().endsWith("/api") && r.request().postDataJSON().command === "studyQueue",
      );
      // A rename affects the queue header and still requires a check.
      peer.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
      await push();
      await refresh;
    } finally {
      release();
    }
    await button("Show answer").click();
    await frame.getByText("Our Sun", { exact: true }).waitFor();
    // The queue can still point to the same card after a policy change.
    // Preserve the answer but require a fresh set of grading choices.
    setConfig(peer.db, "collapseTime", 600, true);
    await push();
    await button("Show updated card").waitFor();
    await frame.getByText("Our Sun", { exact: true }).waitFor();
    await button("Show updated card").click();
    await button("Show answer").click();
    await frame.getByText("Our Sun", { exact: true }).waitFor();
    const { ntid } = peer.db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    updateTemplates(peer.db, Number(ntid), {
      templates: [{ ordinal: 0, answer: "{{FrontSide}}<hr id=answer><strong>{{Back}}</strong>" }],
    });
    await push();
    await button("Show updated card").waitFor();
    assert.equal(await frame.locator("#qa strong").count(), 0);
    await button("Show updated card").click();
    await button("Show answer").click();
    await frame.locator("#qa strong").filter({ hasText: "Our Sun" }).waitFor();
    grade(peer.db, "easy");
    await push();
    await button("Continue review").waitFor();
    await frame.getByText("Our Sun", { exact: true }).waitFor();
    await button("Continue review").click();
    await frame.getByText("Largest planet?", { exact: true }).waitFor();
    await button("Show answer").click();
    await frame.getByText("Jupiter, the gas giant", { exact: true }).waitFor();
    grade(peer.db, "easy");
    grade(peer.db, "easy");
    await push();
    await button("Finish review").waitFor();
    await frame.getByText("Jupiter, the gas giant", { exact: true }).waitFor();
    assert(!reads.includes("gradeStudyCard"));
    await Promise.all([review.waitForEvent("close"), button("Finish review").click()]);
  },
);
