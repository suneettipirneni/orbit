import assert from "node:assert/strict";
import test from "node:test";
import { libraryClock } from "../src/library-clock.ts";

test("tab changes share a minute deadline, including rollover and return from background", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100_000 });
  let reads = 0;
  const clock = libraryClock(() => reads++);
  for (let i = 0; i < 10; i++) {
    const leave = clock.focus();
    t.mock.timers.tick(5000);
    leave();
  }
  assert.equal(reads, 0);
  const leave = clock.focus();
  const second = clock.focus();
  t.mock.timers.tick(10000);
  assert.equal(reads, 1);
  clock.timing(162);
  second();
  t.mock.timers.tick(2000);
  assert.equal(reads, 2);
  clock.timing(162);
  clock.foreground();
  assert.equal(reads, 3);
  leave();
  t.mock.timers.tick(120000);
  assert.equal(reads, 3);
  clock.focus()();
  assert.equal(reads, 4);
});
