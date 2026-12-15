import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { swiftExchange } from "./swift-exchange.ts";
import { skipStockAnki } from "./stock-anki.ts";

// Use the same relay and stock scheduling assertions as the simulator.
// Only the credential store is process-local in this SwiftPM test build.
test(
  "macOS Swift exchanges encrypted changes with Node and matches stock Anki across undo",
  { skip: !process.env.ORBIT_SYNC_SWIFT_HOST },
  async (t) => {
    assert.equal(process.platform, "darwin");
    assert.equal(skipStockAnki, false, "Install the pinned Anki wheel with uv sync --frozen");
    await swiftExchange(t, "macOS", async (seed, scheduling) => {
      const runner = spawn("bash", ["apps/mobile/test-swift-host.sh"], {
        cwd: new URL("../../../", import.meta.url),
        stdio: "inherit",
        env: { ...process.env, ORBIT_TEST_SEED: seed, ORBIT_TEST_SCHEDULING: scheduling },
      });
      const [code, signal] = await once(runner, "exit");
      assert.equal(code, 0, "Swift tests failed " + (signal ?? code));
    });
  },
);
