import "./mobile-host.js";
import { device } from "./platform.js";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
const { managePairing } = await import("../src/pairing.ts");

function pairedDevice(t: TestContext, overrides: Record<string, unknown>) {
  const original = { ...device.module };
  t.after(() => {
    for (const key of Object.keys(device.module)) if (!(key in original)) delete device.module[key];
    Object.assign(device.module, original);
  });
  return Object.assign(
    device.module,
    { hasOrbitProfile: () => true, needsOrbitRecovery: () => true },
    overrides,
  );
}
function choose(label: string) {
  device.alerts
    .at(-1)[2]
    .find((item) => item.text === label)
    .onPress();
}
test("pairing offers recovery before key rotation and preserves the original collection", async (t) => {
  const selected: boolean[] = [];
  const before = pairedDevice(t, {
    selectOrbitProfile: (paired: boolean) => selected.push(paired),
    canRotateOrbit: () => false,
  });
  const menu = () => managePairing(() => assert.fail("Unexpected import"));

  menu();
  assert.match(device.alerts.at(-1)[0], /Restore sync/);
  choose("Original collection");
  assert.deepEqual(selected, [false]);
  before.needsOrbitRecovery = () => false;
  menu();
  choose("Switch to new keys");
  assert.match(device.alerts.at(-1)[0], /original collection/);
  before.canRotateOrbit = () => true;
  menu();
  choose("Recover from snapshot");
  assert.match(device.alerts.at(-1)[0], /snapshot/);
  menu();
  choose("Paired collection");
  assert.deepEqual(selected, [false, true]);
});

test("recovery and replacement use the selected invitation and release temporary files", async (t) => {
  const actions: string[] = [];
  const uri = "file:///cache/invite.orbit";
  t.after(() => {
    delete device.document;
    delete device.fileText;
  });
  pairedDevice(t, {
    canRotateOrbit: () => true,
    recoverOrbit: async (source: string) => actions.push("recover " + source),
    prepareOrbitSnapshot: async (mode: string, source: string) => {
      actions.push(mode + " " + source);
      return JSON.stringify({ id: mode });
    },
    finishOrbitSnapshot: async (id: string, publish: boolean) => actions.push(id + " " + publish),
  });
  let pending: Promise<void>;
  const menu = () =>
    managePairing((work) => {
      pending = work();
    });

  device.document = { canceled: false, assets: [{ name: "invite.txt", uri }] };
  menu();
  choose("Choose invitation");
  await assert.rejects(pending!, /local .orbit/);
  assert.equal(device.deleted, uri);
  assert.deepEqual(actions, []);
  device.document.assets[0].name = "invite.orbit";
  device.fileText = "enrollment";
  for (const [option, success] of [
    ["", "Sync access restored"],
    ["Switch to new keys", "New keys installed"],
    ["Recover from snapshot", "Paired collection recovered"],
  ]) {
    delete device.deleted;
    menu();
    if (option) choose(option);
    choose("Choose invitation");
    await pending!;
    assert.equal(device.alerts.at(-1)[0], success);
    assert.equal(device.deleted, uri);
    device.module.needsOrbitRecovery = () => false;
  }
  assert.deepEqual(actions, [
    "recover enrollment",
    "rotate enrollment",
    "rotate true",
    "rebuild enrollment",
    "rebuild true",
  ]);
  device.module.needsOrbitRecovery = () => {
    throw Error("locked");
  };
  menu();
  assert.match(device.alerts.at(-1)[0], /check sync access/);
});
