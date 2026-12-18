import { readFileSync, writeFileSync } from "node:fs";
import { parseChecklist, summary, totals, tracker, updateSummary } from "./progress/report.ts";

const [option, extra] = process.argv.slice(2);
if (extra || (option && !["--check", "--write", "--open", "--json"].includes(option)))
  throw Error("Use pnpm sync:progress [--open | --json | --write | --check]");
const source = readFileSync(tracker, "utf8");
const slices = parseChecklist(source);
const report = summary(slices);
const updated = updateSummary(source, report);
if (option === "--json") {
  console.log(
    JSON.stringify(
      {
        overall: totals(slices.flatMap((slice) => slice.checks)),
        slices: slices.map((slice) => ({ name: slice.name, ...totals(slice.checks) })),
      },
      null,
      2,
    ),
  );
} else {
  console.log(report);
  if (option === "--write" && source !== updated) writeFileSync(tracker, updated);
  if (option === "--check" && source !== updated)
    throw Error("Stale sync progress. Run pnpm sync:progress --write.");
  if (option === "--open") {
    for (const slice of slices) {
      const pending = slice.checks.filter((check) => check.status !== "verified");
      if (!pending.length) continue;
      console.log("\n" + slice.name);
      for (const check of pending)
        console.log(
          "- " + check.status + " · " + check.description.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
        );
    }
  }
}
