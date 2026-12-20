import assert from "node:assert/strict";
import test from "node:test";
import { bundleSource } from "./bundle-source.mjs";

const asset = "apps/web/dist/assets/screen-title-CLLUQoVM.js";
const ranges = { functions: [{ ranges: [{ startOffset: 0, endOffset: 4, count: 1 }] }] };

test("missing script text is recoverable only for a matching hashed chunk", () => {
  assert.equal(bundleSource(ranges, asset, "a🪐b"), "a🪐b");
  assert.throws(() => bundleSource(ranges, asset, "extra"), /Bundle changed/);
  assert.throws(() => bundleSource(ranges, "apps/web/dist/app.js", "text"), /Bundle changed/);
  assert.throws(() => bundleSource({}, asset, "text"), /Bundle changed/);
});
test("captured script text must match even when lengths agree", () => {
  const entry = { ...ranges, source: "text" };
  assert.equal(bundleSource(entry, asset, "text"), "text");
  assert.throws(() => bundleSource(entry, asset, "edit"), /Bundle changed/);
});
