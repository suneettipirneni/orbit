import assert from "node:assert/strict";
import test from "node:test";
import { transferSession } from "../src/transfer-session.ts";
import type { Call, Commands, WorkspacePrompt } from "@orbit/contracts";

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((ready) => {
    resolve = ready;
  });
  return { promise, resolve };
}
const options = {
  with_scheduling: true,
  with_deck_configs: false,
  merge_notetypes: false,
  update_notes: 1,
  update_notetypes: 2,
};
const file = {
  profile: "One",
  collectionId: "one",
  filename: "Math.apkg",
  kind: "deck" as const,
  packageOptions: options,
  counts: { notes: 12 },
  path: "/test-only/staged/deck.apkg",
};
test("the host owns one import choice, defers to other operations and waits for an accepted merge when quitting", async () => {
  let upstream: WorkspacePrompt | null = null;
  const started = signal(),
    finish = signal();
  const service: Call = async (command, input) => {
    if (command === "workspacePrompt") return upstream as Commands[typeof command]["output"];
    if (command === "commitPreparedFile" && "options" in input) {
      assert.deepEqual(input.options, options);
      started.resolve();
      await finish.promise;
      return null;
    }
    throw Error("Expired " + command);
  };
  const shown = signal();
  const session = transferSession(service, shown.resolve);
  const open = session.call("importPreparedFile", file);
  await shown.promise;
  const prompt = await session.call("workspacePrompt", {});
  assert.equal(prompt?.title, "Import deck package");
  const ticket = prompt!.ticket;
  upstream = { ticket: "sync", title: "Sync", message: "In progress", action: null };
  assert.equal((await session.call("workspacePrompt", {}))?.ticket, "sync");
  await assert.rejects(
    session.call("answerWorkspacePrompt", { ticket, accepted: true, options }),
    /attention/,
  );
  upstream = null;
  await assert.rejects(
    session.call("answerWorkspacePrompt", { ticket, accepted: true }),
    /options/,
  );
  await session.call("answerWorkspacePrompt", { ticket, accepted: true, options });
  await started.promise;
  assert.equal((await session.call("workspacePrompt", {}))?.working, true);
  await assert.rejects(
    session.call("answerWorkspacePrompt", { ticket, accepted: true, options }),
    /expired/i,
  );
  let closed = false;
  const quitting = session.close().then(() => {
    closed = true;
  });
  await Promise.resolve();
  assert.equal(closed, false);
  finish.resolve();
  await quitting;
  await open;
  assert.equal(await session.call("workspacePrompt", {}), null);
});

const overwrite = {
  profile: "One",
  collectionId: "one",
  title: "Replace existing file?",
  message: "Notes.txt already exists.",
  action: "Replace file",
};

for (const outcome of ["accept", "cancel", "quit", "profile change", "collection replaced"]) {
  test("Electron transfer confirmation handles " + outcome, async () => {
    let checks = 0;
    let upstream: WorkspacePrompt | null = null;
    let currentCollection = "one";
    const service: Call = async (command, input) => {
      if (command === "workspacePrompt") return upstream as Commands[typeof command]["output"];
      if (command === "verifyImportCollection") {
        checks++;
        assert.deepEqual(input, { profile: "One", collectionId: "one" });
        if (currentCollection !== overwrite.collectionId) throw Error("The collection changed.");
        return null;
      }
      throw Error("Unexpected service command " + command);
    };
    const shown = signal();
    const session = transferSession(service, shown.resolve);
    const result = session.confirm(overwrite);
    await shown.promise;
    const prompt = await session.call("workspacePrompt", {});
    assert.equal(prompt?.message, overwrite.message);
    const ticket = prompt!.ticket;
    await assert.rejects(session.confirm(overwrite), /already running/);
    await assert.rejects(session.call("importPreparedFile", file), /already running/);
    await assert.rejects(
      session.call("answerWorkspacePrompt", { ticket, accepted: true, options }),
      /options/,
    );
    upstream = { ticket: "sync", title: "Sync", message: "In progress", action: null };
    assert.equal((await session.call("workspacePrompt", {}))?.ticket, "sync");
    await assert.rejects(
      session.call("answerWorkspacePrompt", { ticket, accepted: true }),
      /attention/,
    );
    upstream = null;
    if (outcome === "quit") await session.close();
    else if (outcome === "profile change") session.invalidate();
    else {
      if (outcome === "collection replaced") currentCollection = "two";
      await session.call("answerWorkspacePrompt", { ticket, accepted: outcome !== "cancel" });
    }
    if (outcome === "collection replaced") await assert.rejects(result, /collection changed/);
    else assert.equal(await result, outcome === "accept");
    assert.equal(checks, outcome === "accept" || outcome === "collection replaced" ? 2 : 1);
    assert.equal(await session.call("workspacePrompt", {}), null);
  });
}

test("changing profiles during the initial identity check cannot open a stale confirmation", async () => {
  const checked = signal();
  const service: Call = async (command) => {
    if (command === "verifyImportCollection") await checked.promise;
    else assert.equal(command, "workspacePrompt");
    return null;
  };
  const session = transferSession(service, () => {});
  const result = session.confirm(overwrite);
  session.invalidate();
  checked.resolve();
  assert.equal(await result, false);
  assert.equal(await session.call("workspacePrompt", {}), null);
});
