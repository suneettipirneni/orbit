import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

export function testDirectory(t: TestContext) {
  const directory = mkdtempDisposableSync(join(tmpdir(), "orbit-test-"));
  t.after(() => directory.remove());
  return directory.path;
}
