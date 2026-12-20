import { join } from "node:path";
import type { TestContext } from "node:test";
import { openAnkiCollection } from "@orbit/anki.js/node";
import { testDirectory } from "../../../../scripts/test/directory.ts";

export function openTestCollection(t: TestContext) {
  return openAnkiCollection(join(testDirectory(t), "collection.anki2"), { create: true });
}
