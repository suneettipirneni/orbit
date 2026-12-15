import { execFile } from "node:child_process";
import test from "node:test";
import { promisify } from "node:util";
import { swiftExchange } from "./swift-exchange.ts";

const simulator = process.env.ORBIT_SYNC_SIMULATOR;
test(
  "Mac and iOS exchange decks, edited content, review history, progress and media",
  { skip: !simulator },
  (t) =>
    swiftExchange(t, "simulator", async (endpoint, scheduling) => {
      const { stdout } = await promisify(execFile)(
        "bash",
        ["apps/mobile/test-engine.sh", simulator!],
        {
          cwd: new URL("../../../", import.meta.url),
          env: {
            ...process.env,
            TEST_RUNNER_ORBIT_TEST_SEED: endpoint,
            TEST_RUNNER_ORBIT_TEST_SCHEDULING: scheduling,
          },
          maxBuffer: 16 * 1024 * 1024,
        },
      ).catch((error: { stdout?: string }) => {
        console.error(
          error.stdout
            ?.split("\n")
            .filter((line) => line.includes("error:") || line.includes("✘"))
            .join("\n"),
        );
        throw error;
      });
      console.log(
        stdout
          .split("\n")
          .filter((line) => line.includes("tests passed") || line.includes("TEST SUCCEEDED"))
          .join("\n"),
      );
    }),
);
