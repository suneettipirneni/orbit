import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

test("a failed media subscription cannot leave either transfer loop running", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let releases = 0;
  let transfers = 0;
  let lateWake;
  const step = async () => {
    transfers++;
    return null;
  };
  assert.throws(
    () =>
      client.connect({
        step,
        subscribe() {
          return () => releases++;
        },
        media: {
          step,
          subscribe(wake) {
            // Simulate a host delivering pending work while attaching the
            // first of several listeners, then failing to attach the rest.
            lateWake = wake;
            wake();
            throw Error("Cannot watch files");
          },
        },
      }),
    /Cannot watch files/,
  );
  assert.equal(releases, 1);
  lateWake();
  client.setPaused(true);
  client.setPaused(false);
  client.syncNow();
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.equal(transfers, 0);

  // A later mount of the same profile can create a healthy connection.
  client.connect({ step });
  t.mock.timers.tick(0);
  await setImmediate();
  assert.equal(transfers, 1);
});
