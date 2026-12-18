// Build the same closed SQLite fixture as the browser benchmark. Only a
// generated database goes into the test host, never an installed profile.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { largeLibrary, prepareReviewLimits } from "./test/review-library.ts";

test("mobile grade and note receipts survive reopen with and without sync", (t) => {
  const library = largeLibrary(t);
  {
    using db = openCollection(library.path);
    prepareReviewLimits(db, 1000);
  }
  const device = process.env.ORBIT_TEST_DEVICE;
  const script = device
    ? ["apps/mobile/test-engine.sh", device]
    : ["apps/mobile/test-swift-host.sh", "--filter", "MobileReceiptTests"];
  const log = execFileSync("bash", script, {
    cwd: new URL("../../", import.meta.url),
    env: { ...process.env, ORBIT_RECEIPT_FIXTURE: library.path },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  // A valid Xcode destination can still run zero tests if a filter or
  // bundled resource is wrong. Require every timing in both modes.
  for (const paired of [false, true]) {
    for (const operation of ["grade", "next", "note"]) {
      const prefix = `Mobile receipts paired=${paired} ${operation} n=1000 `;
      const result = log.split("\n").find((line) => line.includes(prefix));
      assert(result, "Missing result for " + prefix);
      console.log(result);
    }
  }
});
