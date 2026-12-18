import assert from "node:assert/strict";
import test from "node:test";
import { linkDelay } from "./relay-latency.ts";
import { reconnectClock } from "./review-reconnect.ts";

test("concurrent requests share a 20 Mbps link without multiplying propagation latency", () => {
  let time = 0;
  const upload = linkDelay(50, 20, () => time);
  const download = linkDelay(50, 20, () => time);

  // 250 kB occupies 100 ms of wire time. A second socket on the same
  // link must wait, while the opposite direction is free to transmit.
  assert.equal(upload(250_000), 125);
  assert.equal(upload(250_000), 225);
  assert.equal(download(250_000), 125);
  time = 150;
  assert.equal(upload(125_000), 125);
  time = 500;
  assert.equal(upload(250_000), 125);
  assert.equal(linkDelay(50, Infinity, () => time)(250_000), 25);
});

test("only committed progress after release counts toward the original backlog", () => {
  let time = 0;
  const clock = reconnectClock(10_000, () => time);
  clock.applied(100);
  time = 1000;
  clock.start();
  time += 50;
  clock.applied(0);
  time += 125;
  clock.applied(256);
  clock.start();
  time += 4500;
  clock.applied(9999);
  assert.throws(() => clock.result(), /Missing committed/);
  time += 100;
  // A single response can include the first new grades. Further echoes
  // should never extend the reported duration of the original backlog.
  clock.applied(10_003);
  time += 500;
  clock.applied(10_050);
  assert.deepEqual(clock.result(), { first: 175, drained: 4775 });
});
