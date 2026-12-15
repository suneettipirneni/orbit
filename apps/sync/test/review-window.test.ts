import { activeStudyFrame } from "./active-study-frame.ts";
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

async function openReviewer(mac: string, cleanup: ReturnType<typeof fixture>["cleanup"]) {
  const { _electron } = await import("playwright-core");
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
  return { app, workspace, review };
}

test(
  "sync holds a revealed answer until the student accepts the new queue",
  { skip: !executablePath, timeout: 60000 },
  async (t) => {
    const { updateTemplates } =
      await import("../../../packages/anki-renderer/src/node/collection/notetypes.ts");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
    const push = async () => {
      const sent = await peer.step(false, AbortSignal.timeout(5000));
      assert.equal(sent.pending, 0);
    };
    const { workspace, review } = await openReviewer(mac, cleanup);
    const frame = activeStudyFrame(review);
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

test(
  "previous card info receives an offline alternative without replacing the current question",
  { skip: !executablePath, timeout: 45000 },
  async (t) => {
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
    grade(peer.db, "good");
    const { app, workspace, review } = await openReviewer(mac, cleanup);
    // Hold the phone offline until the Mac has confirmed Easy and the
    // inspector has painted the previous card's single active answer.
    function confirmed(cursor: number) {
      return workspace.waitForResponse(
        async (response) => {
          if (
            !response.url().endsWith("/api") ||
            response.request().postDataJSON().command !== "orbitSyncStep"
          )
            return false;
          const page = await response.json();
          return page?.cursor >= cursor && page.pending === 0;
        },
        { timeout: 12000 },
      );
    }
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    await Promise.all([
      confirmed(1),
      review.getByRole("button", { name: "Easy", exact: true }).click(),
    ]);
    const question = activeStudyFrame(review).getByText("Largest planet?", { exact: true });
    await question.waitFor();
    const opening = app.waitForEvent("window", { timeout: 8000 });
    await app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById("review-info-previous");
      if (!item?.enabled) throw Error("Expected a previous card");
      item.click();
    });
    const info = await opening;
    info.setDefaultTimeout(8000);
    const log = info.locator(".review-activity");
    await log.getByText("1 entry", { exact: true }).waitFor();
    const compare = log.getByRole("button", { name: "Compare answers" });
    assert.equal(await compare.count(), 0);
    await peer.step(false, AbortSignal.timeout(5000));
    await compare.click();
    const dialog = info.getByRole("dialog", { name: "Compare answers" });
    await dialog.getByText(/^Good ·/).waitFor();
    await dialog.getByText(/^Easy ·/).waitFor();
    await Promise.all([confirmed(3), dialog.getByRole("button", { name: "Keep current" }).click()]);
    await dialog.getByText("All changes reviewed.").waitFor();
    await info.keyboard.press("Escape");
    await compare.waitFor({ state: "detached" });
    await question.waitFor();
    await peer.step(false, AbortSignal.timeout(5000));
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  },
);

test(
  "the desktop summary shows offline saves and clears after a clean echo",
  { skip: !executablePath, timeout: 50000 },
  async (t) => {
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    const relay = await startRelay();
    config.url = relay.url;
    await relay.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const { app, workspace, review } = await openReviewer(mac, cleanup);
    const button = (name: string) => review.getByRole("button", { name, exact: true });
    await button("Show answer").click();
    await button("Easy").click();
    await activeStudyFrame(review).getByText("Largest planet?").waitFor();
    const opening = app.waitForEvent("window", { timeout: 8000 });
    await button("End session").click();
    const summary = await opening;
    summary.setDefaultTimeout(10000);
    const notice = summary.getByText(
      "Changes saved here. Reconnect to sync before switching devices.",
    );
    await notice.waitFor();
    assert(await summary.getByRole("button", { name: "Undo last rating" }).isEnabled());

    // A clean echo retires the upload without changing card content.
    // Only the owning window has a connection. The summary must follow
    // its status even if no other event asks for a fresh review count.
    await startRelay(Number(new URL(config.url).port));
    await workspace.evaluate(() => window.dispatchEvent(new Event("online")));
    await summary.getByText(/before switching devices/).waitFor({ state: "detached" });
    const peer = connect(phone);
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  },
);
