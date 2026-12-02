import assert from "node:assert/strict";
import { chmod, copyFile, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyArchiveCopy } from "../src/verify-archive-copy.ts";

test("a metadata change during staging requires matching archive bytes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-archive-copy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  const copy = join(dir, "snapshot");
  const time = new Date("2020-01-01T00:00:00Z");
  await writeFile(source, "first", { mode: 0o600 });
  await utimes(source, time, time);
  const before = await stat(source, { bigint: true });
  await copyFile(source, copy);
  await chmod(source, 0o644);
  await verifyArchiveCopy(source, copy, before);
  await writeFile(source, "other");
  await utimes(source, time, time);
  await assert.rejects(verifyArchiveCopy(source, copy, before), /package changed/);
});
