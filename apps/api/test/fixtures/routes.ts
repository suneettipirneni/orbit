import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Command, Commands } from "@orbit/contracts";
import { listen } from "../../src/server.ts";

export function apiPost(server: { url: string }) {
  const { origin, hash } = new URL(server.url);
  return (command: string, input: unknown = {}) =>
    fetch(origin + "/api", {
      method: "POST",
      headers: { authorization: "Bearer " + hash.slice(1), "content-type": "application/json" },
      body: JSON.stringify({ command, input }),
    });
}

// Invalid input must stop at the listener. Valid requests must dispatch exactly once.
export async function routeChecks(t: TestContext) {
  const calls: { command: Command; input: unknown }[] = [];
  let receipt: unknown;
  const server = await listen(async (command, input) => {
    calls.push({ command, input });
    return receipt as Commands[typeof command]["output"];
  }, false);
  t.after(() => server.close());
  const post = apiPost(server);
  return {
    async reject(command: Command, input: unknown, error = "Unsupported action.") {
      const response = await post(command, input);
      const label = command + " " + JSON.stringify(input);
      assert.equal(response.status, 400, label);
      assert.deepEqual(await response.json(), { error }, label);
      assert.deepEqual(calls, [], label);
    },
    async accept(command: Command, input: unknown, output: unknown = null) {
      receipt = output;
      const response = await post(command, input);
      assert.equal(response.status, 200, command);
      assert.deepEqual(await response.json(), output, command);
      assert.deepEqual(calls.splice(0), [{ command, input }], command);
    },
  };
}
