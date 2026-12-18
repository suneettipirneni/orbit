import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { studyFixture } from "../stalled-study.ts";

const execute = promisify(execFile);
const bundle = "app.orbitflashcards.mobile";
async function simctl(...args: string[]) {
  return (await execute("xcrun", ["simctl", ...args])).stdout.trim();
}

test("packaged iPhone study and live updates survive a stalled relay and restart", async (t) => {
  const app = process.env.ORBIT_SYNC_UI_APP;
  const project = process.env.ORBIT_SYNC_UI_PROJECT;
  assert(
    app && project && existsSync(join(app, "main.jsbundle")),
    "Build a Release simulator app first",
  );
  const study = await studyFixture(t);
  // Create a disposable simulator. Never install over the developer's
  // app or copy a fixture into a collection that could have real cards.
  const device = await simctl(
    "create",
    "Orbit UI " + randomUUID(),
    "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
  );
  assert.match(device, /^[\da-f-]{36}$/i);
  t.after(async () => {
    await simctl("shutdown", device).catch(() => {});
    await simctl("delete", device);
  });
  const stages = ["install", "stalled", "restart", "paused", "reconnect"];
  let beforeLaunch = 0;
  const path = "/" + randomUUID();
  let failure: unknown;
  const driver = createServer(async (req, res) => {
    const stage = stages[0];
    if (!stage || req.url !== path + "/" + stage || req.method !== "GET") {
      res.writeHead(404).end();
      return;
    }
    try {
      if (stage === "install") {
        await simctl("install", device, app);
        const container = await simctl("get_app_container", device, bundle, "data");
        assert(container.includes(device));
        study.install(join(container, "Library", "Application Support"));
      } else if (stage === "stalled") await study.stalled();
      else if (stage === "restart") {
        study.restart();
        beforeLaunch = study.transfers;
      } else if (stage === "paused") {
        // Include both channels. Even an empty media poll would violate a saved pause.
        assert.equal(study.transfers, beforeLaunch);
      } else await study.reconnect();
      console.log("Completed " + stage);
      stages.shift();
      res.writeHead(204).end();
    } catch (error) {
      failure = error;
      res.writeHead(500).end();
    }
  });
  driver.listen(0, "127.0.0.1");
  await once(driver, "listening");
  t.after(() => {
    driver.closeAllConnections();
    driver.close();
  });
  const address = driver.address();
  assert(address && typeof address === "object");
  try {
    await execute(
      "xcodebuild",
      [
        "test",
        "-project",
        project,
        "-scheme",
        "OrbitUI",
        "-destination",
        "id=" + device,
        "-parallel-testing-enabled",
        "NO",
        "-derivedDataPath",
        join(project, "..", "driver-build"),
      ],
      {
        env: {
          ...process.env,
          TEST_RUNNER_ORBIT_UI_URL: "http://127.0.0.1:" + address.port + path,
        },
        maxBuffer: 16 * 1024 * 1024,
        timeout: 360000,
      },
    );
  } catch (error) {
    // The child-process exception includes the whole Xcode build log.
    // Keep the part that identifies the missing control or failed test.
    const result = error as { stdout?: string; stderr?: string };
    console.error(result.stdout?.slice(-14000), result.stderr?.slice(-2000));
    if (failure) throw failure;
    throw Error("iPhone UI test failed during " + (stages[0] ?? "live refresh"));
  }
  assert.deepEqual(stages, []);
  study.verify();
});
