import assert from "node:assert/strict";
import { test } from "node:test";
import { profileTransition } from "../src/profile-transition.ts";

function fixture(saveError = false) {
  const events: string[] = [];
  const names = ["User 1", "Languages"];
  const transition = profileTransition(
    "User 1",
    async () => names,
    async (name) => {
      if (saveError) throw Error("Disk unavailable");
      events.push("saved:" + name);
    },
    () => events.push("quit"),
    () => events.push("relaunch"),
  );
  return { transition, events, names };
}

test("profile switch commits and relaunches only after clean collection shutdown", async () => {
  const { transition, events } = fixture();
  await transition.select("User 1");
  assert.deepEqual(events, []);
  await transition.select("Languages");
  assert.deepEqual(events, ["quit"]);
  await assert.rejects(transition.select("Languages"), /already in progress/);
  await transition.closed(0);
  await transition.closed(0);
  assert.deepEqual(events, ["quit", "saved:Languages", "relaunch"]);
});

test("failed shutdown, vanished target, and failed persistence cannot relaunch", async () => {
  const failed = fixture();
  await failed.transition.select("Languages");
  await failed.transition.closed(1);
  assert.deepEqual(failed.events, ["quit"]);
  const vanished = fixture();
  await vanished.transition.select("Languages");
  vanished.names.pop();
  await assert.rejects(vanished.transition.closed(0), /no longer available/);
  assert.deepEqual(vanished.events, ["quit"]);
  const disk = fixture(true);
  await disk.transition.select("Languages");
  await assert.rejects(disk.transition.closed(0), /Disk unavailable/);
  assert.deepEqual(disk.events, ["quit"]);
});

test("concurrent switch requests schedule a single exit", async () => {
  const { transition, events } = fixture();
  const outcomes = await Promise.allSettled([
    transition.select("Languages"),
    transition.select("Languages"),
  ]);
  assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 1);
  assert.deepEqual(events, ["quit"]);
});

test("cancelled quit clears the selected profile and permits retry", async () => {
  const { transition, events } = fixture();
  await transition.select("Languages");
  transition.cancel();
  await transition.closed(0);
  assert.deepEqual(events, ["quit"]);
  const retry = fixture();
  await retry.transition.select("Languages");
  retry.transition.cancel();
  await retry.transition.select("Languages");
  await retry.transition.closed(0);
  assert.deepEqual(retry.events, ["quit", "quit", "saved:Languages", "relaunch"]);
});

test("active-profile changes run only after a successful close and remain cancellable", async () => {
  const { transition, events, names } = fixture();
  const rename = async () => {
    events.push("renamed");
    names.push("Renamed");
    return "Renamed";
  };
  transition.defer(rename);
  assert.equal(transition.pending, true);
  assert.deepEqual(events, ["quit"]);
  transition.cancel();
  assert.equal(transition.pending, false);
  transition.defer(rename);
  await transition.closed(0);
  assert.deepEqual(events, ["quit", "quit", "renamed", "saved:Renamed", "relaunch"]);
  const failed = fixture();
  failed.transition.defer(async () => {
    throw Error("Must not run");
  });
  await failed.transition.closed(1);
  assert.deepEqual(failed.events, ["quit"]);
});

test("a failed profile mutation cannot save a new selection or schedule relaunch", async () => {
  const { transition, events } = fixture();
  transition.defer(async () => {
    throw Error("Trash unavailable");
  });
  await assert.rejects(transition.closed(0), /Trash unavailable/);
  assert.deepEqual(events, ["quit"]);
});
