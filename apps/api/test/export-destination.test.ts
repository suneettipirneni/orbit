import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportDestination } from "../src/export-destination.ts";

test("publishing preserves a new or externally edited export destination", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "orbit-export-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const profiles = join(dir, "profiles"),
    output = join(dir, "notes.txt"),
    staged = join(dir, "staging");
  await fs.mkdir(profiles);
  await fs.writeFile(staged, "finished");
  const fresh = await exportDestination(output, "txt", profiles);
  await fs.writeFile(output, "original");
  const existing = await exportDestination(output, "txt", profiles);
  await fs.writeFile(output, "replacement");
  for (const choice of [fresh, existing]) {
    await assert.rejects(choice.publish(staged), /destination file changed/);
    assert.equal(await fs.readFile(output, "utf8"), "replacement");
  }
  await (await exportDestination(output, "txt", profiles)).publish(staged);
  assert.equal(await fs.readFile(output, "utf8"), "finished");
});

test("publishes on a volume without hard links", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "orbit-export-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const profiles = join(dir, "profiles"),
    output = join(dir, "notes.txt"),
    staged = join(dir, "staging");
  await fs.mkdir(profiles);
  await fs.writeFile(staged, "finished");
  const mock = t.mock.method(fs, "link", async () => {
    throw Object.assign(new Error("Unsupported"), { code: "ENOTSUP" });
  });
  syncBuiltinESMExports();
  try {
    await (await exportDestination(output, "txt", profiles)).publish(staged);
    assert.equal(await fs.readFile(output, "utf8"), "finished");
    assert.equal(mock.mock.callCount(), 1);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});
