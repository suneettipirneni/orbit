// The Markdown checklist is the source of truth. Read it without booting
// Orbit, starting a relay or downloading packages so anyone can inspect
// progress in a fresh checkout with Node 24.
//
//   [x] + evidence   -> verified -> numerator and denominator
//   [ ] partial      -> remaining             -> denominator
//   [ ] open         -> remaining             -> denominator
//
// A short test and a long device trial can both establish one check.
// Counting individual test cases would let a thousand random seeds for
// one scenario outweigh every missing release check.

import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const tracker = new URL("../../../docs/sync-progress.md", import.meta.url);
const start = "<!-- sync:summary -->";
const end = "<!-- /sync:summary -->";

interface Check {
  /** Current progress or outcome. */
  status: "verified" | "partial" | "open";
  /** Supporting text that explains the choice. */
  description: string;
}
interface Slice {
  /** Name identifying this slice. */
  name: string;
  /** Checks included in this slice. */
  checks: Check[];
}

export function parseChecklist(source: string) {
  const slices: Slice[] = [];
  const seen = new Set<string>();
  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      const name = line.slice(3);
      if (!name.startsWith(slices.length + ". ")) throw Error("Unexpected delivery slice " + name);
      slices.push({ name, checks: [] });
      continue;
    }
    // Once the first slice starts, every non-blank line must be a
    // checkbox or a heading. Silently skipping a typo like "-[ ]" would
    // shrink the denominator and make progress appear to increase.
    if (!line.trim() || (!slices.length && !line.trimStart().startsWith("- ["))) continue;
    const match = /^- \[([x ])\] (\*\*Partial\*\* )?(.+)$/.exec(line);
    const slice = slices.at(-1);
    if (!slice || !match || (match[1] === "x" && match[2])) throw Error("Invalid check " + line);

    const status = match[1] === "x" ? "verified" : match[2] ? "partial" : "open";
    const description = match[3];
    if (seen.has(description)) throw Error("Duplicate check " + description);
    seen.add(description);

    // This checks that a reviewer can follow the evidence. Only a human
    // reviewing the test result or measurement can sign off on the gate.
    const links = [...description.matchAll(/\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)/g)];
    if (status !== "open" && !links.length) throw Error("Missing evidence for " + description);
    for (const [, target] of links) {
      if (
        !/^(?:\.\.\/|[\w.-])/.test(target) ||
        target.includes(":") ||
        !statSync(fileURLToPath(new URL(target, tracker)), { throwIfNoEntry: false })?.isFile()
      )
        throw Error("Missing local evidence file " + target);
    }
    slice.checks.push({ status, description });
  }
  if (slices.length !== 6 || slices.some((slice) => !slice.checks.length))
    throw Error("Expected six non-empty delivery slices from docs/sync-engine.md.");
  return slices;
}

export function totals(checks: Check[]) {
  const verified = checks.filter((check) => check.status === "verified").length;
  const partial = checks.filter((check) => check.status === "partial").length;
  const total = checks.length;
  const remaining = total - verified;
  // Round once, then take the complement. For example, 1 of 3 checks
  // is 33.3% verified and 66.7% remaining, even if slices differ in size.
  const tenths = Math.round((1000 * verified) / total);
  return {
    verified,
    partial,
    open: remaining - partial,
    total,
    remaining,
    percent: tenths / 10,
    left: (1000 - tenths) / 10,
  };
}

export function summary(slices: Slice[]) {
  const overall = totals(slices.flatMap((slice) => slice.checks));
  const rows = slices.map((slice) => {
    const s = totals(slice.checks);
    return [
      slice.name,
      s.verified + "/" + s.total,
      s.partial,
      s.open,
      s.percent.toFixed(1) + "%",
    ].map(String);
  });
  const columns = ["Delivery slice", "Verified", "Partial", "Open", "Complete"];
  const widths = columns.map((title, i) =>
    Math.max(title.length, ...rows.map((row) => row[i].length)),
  );
  const row = (cells: string[]) =>
    "| " + cells.map((cell, i) => cell.padEnd(widths[i])).join(" | ") + " |";
  return [
    `**${overall.percent.toFixed(1)}% verified · ${overall.left.toFixed(1)}% remaining**`,
    "",
    `${overall.verified} of ${overall.total} functional checks verified.` +
      (overall.remaining ? ` ${overall.partial} partial and ${overall.open} open.` : ""),
    "",
    row(columns),
    row(widths.map((n) => "-".repeat(n))),
    ...rows.map(row),
  ].join("\n");
}

export function updateSummary(source: string, report: string) {
  if (
    source.split(start).length !== 2 ||
    source.split(end).length !== 2 ||
    source.indexOf(start) > source.indexOf(end) ||
    source.indexOf(end) > source.indexOf("\n## 0. ")
  )
    throw Error("Expected one progress summary block.");
  return (
    source.slice(0, source.indexOf(start) + start.length) +
    "\n\n" +
    report +
    "\n\n" +
    source.slice(source.indexOf(end))
  );
}
