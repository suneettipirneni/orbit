import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { TestContext } from "node:test";
import { compareWithAnki, type Cycle } from "./comparison.ts";
import { exercise } from "./exercise.ts";
import { scenarios, type Scenario } from "./seed.ts";

type Observation = { scenario: Scenario; replay: Cycle; direct?: Cycle };

// The existing integration test exercises pairing and network delivery.
// Here we need to stop *between* the two relay entries, before undo
// erases the evidence of an incorrect grade. Serve the exact ordered
// entries and starting database to the test host, keeping expected rows
// on the Mac. Only these disposable fixtures ever use this route.
export async function schedulingSimulator(t: TestContext) {
  const cases: Awaited<ReturnType<typeof exercise>>[] = [];
  for (const scenario of scenarios) cases.push(await exercise(t, scenario));
  const input = JSON.stringify(cases.map(({ sample }) => sample));
  const route = "/" + randomUUID();
  let report: Observation[] | undefined;
  const server = createServer(async (request, response) => {
    if (request.url !== route || report) {
      response.writeHead(404).end();
      return;
    }
    if (request.method === "GET") {
      response
        .writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json" })
        .end(input);
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    try {
      let body = "";
      request.setEncoding("utf8");
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 65536) throw new Error("Oversized scheduling report");
      }
      report = JSON.parse(body);
      response.writeHead(204).end();
    } catch {
      response.writeHead(400).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert(address && typeof address === "object");
  return {
    url: "http://127.0.0.1:" + address.port + route,
    verify() {
      assert(report, "Swift did not return scheduling observations");
      assert.deepEqual(
        report.map((row) => row.scenario),
        scenarios,
      );
      for (const [index, { scenario, replay, direct }] of report.entries()) {
        const { plain, cycle } = cases[index];
        assert.deepEqual(replay, cycle, scenario + " replay on iOS");
        // A tap on iOS gets its own timestamp and duration, so run a
        // fresh stock collection against that tap instead of the Mac's.
        if (scenario === "custom") assert.equal(direct, undefined);
        else {
          assert(direct);
          compareWithAnki(scenario, plain, "ios", direct);
        }
      }
      console.log(
        "iOS replay and stock Anki scheduling comparisons passed for " + scenarios.join(", "),
      );
    },
  };
}
