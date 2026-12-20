import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki.js";

// Own only the temporary database lifetime. Each test seeds its own data and
// explicitly reopens the database when it needs to verify persistence.
export async function testCollection(t: TestContext, options: { language?: string } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-collection-"));
  const path = join(dir, "collection.anki2");
  let current: CoreCollection;
  t.after(async () => {
    try {
      current?.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  current = openCollection(path, { create: true, ...options });
  return {
    get core() {
      return current;
    },
    reopen() {
      current.close();
      current = openCollection(path);
      return current;
    },
  };
}
