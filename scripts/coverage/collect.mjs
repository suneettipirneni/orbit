// Node's raw V8 output also includes the runtime and every dependency.
// Keep only workspace scripts before writing each test process's ranges.
import { Session } from "node:inspector";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

const root = new URL("../../", import.meta.url);
const session = new Session();
session.connect();
session.post("Profiler.enable");
session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
process.once("exit", () => {
  session.post("Profiler.takePreciseCoverage", (error, { result }) => {
    if (error) throw error;
    const entries = result.filter(
      ({ url }) =>
        url.startsWith(root.href) &&
        !url.includes("/node_modules/") &&
        !url.includes("/test/") &&
        !url.includes("/dist/"),
    );
    if (entries.length)
      writeFileSync(
        join(process.env.ORBIT_COVERAGE, randomUUID() + ".json"),
        JSON.stringify(entries),
      );
  });
});
