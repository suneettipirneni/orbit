import assert from "node:assert/strict";
import test from "node:test";
import type { Call } from "@orbit/contracts";
import { listen } from "../src/server.ts";
test("forecast API validates scope, preference and inclusive bounds before dispatch", async () => {
  const calls: { command: string; input: unknown }[] = [];
  const call: Call = async (command, input) => {
    calls.push({ command, input });
    return null as never;
  };
  const server = await listen(call, false);
  try {
    const url = new URL(server.url);
    const post = (command: string, input: unknown) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command, input }),
      });
    for (const input of [
      null,
      {},
      { search: 1 },
      { search: "", lower: 0, upper: -1 },
      { search: "", lower: 0.5, upper: 1 },
      { search: "", lower: 0, upper: 1e20 },
    ])
      assert.equal((await post("forecastCardSearch", input)).status, 400);
    assert.equal((await post("dueForecast", { search: 1 })).status, 400);
    assert.equal((await post("statistics", { days: 30, includeForecast: "false" })).status, 400);
    assert.equal((await post("setForecastBacklog", { show: "true" })).status, 400);
    assert.equal(calls.length, 0);
    for (const [command, input] of [
      ["forecastCardSearch", { search: "deck:Default", lower: -7, upper: 0 }],
      ["dueForecast", { search: "" }],
      ["setForecastBacklog", { show: false }],
    ] as const) {
      assert.equal((await post(command, input)).status, 200);
      assert.deepEqual(calls.at(-1), { command, input });
    }
  } finally {
    await server.close();
  }
});
