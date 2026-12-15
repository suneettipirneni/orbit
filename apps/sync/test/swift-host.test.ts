import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { schedulingBridge } from "./scheduling/swift.ts";
import { skipStockAnki } from "./stock-anki.ts";

// The simulator test also checks Keychain, pairing and device identity.
// This route isolates the Swift actor and the C ABI. Pass only disposable
// scheduling inputs, never the pairing endpoint or a real profile.
test(
  "macOS Swift replays grades and matches stock Anki across undo",
  {
    skip: !process.env.ORBIT_SYNC_SWIFT_HOST,
  },
  async (t) => {
    assert.equal(process.platform, "darwin");
    assert.equal(skipStockAnki, false, "Install the pinned Anki wheel with uv sync --frozen");
    const bridge = await schedulingBridge(t, "macOS");
    const runner = spawn("bash", ["apps/mobile/test-swift-host.sh"], {
      cwd: new URL("../../../", import.meta.url),
      stdio: "inherit",
      env: { ...process.env, ORBIT_TEST_SEED: undefined, ORBIT_TEST_SCHEDULING: bridge.url },
    });
    const [code, signal] = await once(runner, "exit");
    assert.equal(code, 0, "Swift tests failed " + (signal ?? code));
    // Swift Testing considers disabled cases successful. Require actual
    // observations for every scenario before accepting the run.
    bridge.verify();
  },
);
