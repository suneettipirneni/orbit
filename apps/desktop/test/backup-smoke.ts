import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen } from "@orbit/api";
import { root, startEngine } from "@orbit/collection/test-engine";
import { replaceCollection } from "../src/desktop-collection-import.ts";
import type { Call, Commands } from "@orbit/contracts";

const directory = await mkdtemp(join(tmpdir(), "orbit-backup-smoke-"));
let engine: ReturnType<typeof startEngine>;
const call: Call = (command, input) => engine.call(command, input);
const server = await listen(async (command, input) => {
  if (command !== "restoreBackup") return call(command, input);
  const { id } = input as Commands["restoreBackup"]["input"];
  const context = await call("transferContext", {});
  const started = await replaceCollection(
    { backupId: id },
    context,
    call,
    () => {},
    (run) => run(),
    (prompt) => call("confirmTransfer", prompt),
  );
  return { started } as Commands[typeof command]["output"];
}, true);
try {
  engine = startEngine(join(root, "apps/desktop/test/backup_driver.py"), [], {
    ORBIT_DATA_DIR: directory,
    ORBIT_WORKSPACE_URL: server.url,
    PYTHONPATH: join(root, "packages/collection/test/oracle"),
    ANKI_SINGLE_INSTANCE_KEY: "orbit-backup-" + directory.split("/").at(-1),
  });
  assert.equal(await engine.closed, 0);
} finally {
  server.close();
}
const expected = JSON.parse(await readFile(join(directory, "expected.json"), "utf8"));
const reopened = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [
  join(directory, "User 1", "collection.anki2"),
]);
try {
  const notes = await reopened.call("browseNotes", {
    query: 'deck:"Night sky"',
    scope: "all",
    page: 0,
  });
  assert.equal(notes.total, 1);
  assert.equal(notes.rows[0].id, expected.noteId);
  const card = await reopened.call("cardInfo", { cardId: expected.cards[0][0] });
  assert.equal(card.reviews, expected.cards[0][7]);
  assert.equal(card.intervalDays, expected.cards[0][6]);
  assert.equal(card.fields[1].value, "Saturn");
} finally {
  reopened.close();
  await reopened.closed;
}
console.log(
  "Verified recovery after process exit. Screenshots and disposable profiles:",
  directory,
);
