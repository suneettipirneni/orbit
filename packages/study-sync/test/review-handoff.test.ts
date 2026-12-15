import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "@orbit/sync-client";
import { reviewHandoff } from "../src/review-handoff.ts";

test("handoff follows unconfirmed work even before the library warning", (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const local = client.getSnapshot();
  assert.equal(reviewHandoff(local, false), null);
  const pending = { ...local, pending: 1 };
  assert.equal(reviewHandoff(pending, false), "waiting");
  const offline = { ...pending, offline: true };
  assert.equal(reviewHandoff(offline, false), "offline");
  assert.equal(reviewHandoff(offline, true), "paused");
  assert.equal(reviewHandoff({ ...offline, accessDenied: true }, false), "recovery");
  assert.equal(reviewHandoff({ ...offline, serverStorageFull: true }, false), "recovery");
  // After the echo a retained grade can still need comparison. Its
  // conflict notice is independent of the reminder about pending work.
  assert.equal(reviewHandoff({ ...offline, pending: 0, conflicts: 1 }, false), null);
});
