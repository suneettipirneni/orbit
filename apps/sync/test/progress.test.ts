import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseChecklist, summary, totals, tracker, updateSummary } from "../progress/report.ts";

const evidence = "[measurement](sync-measurements.md)";
const checklist = Array.from(
  { length: 6 },
  (_, i) => `## ${i}. Slice\n- [x] Check ${i} ${evidence}`,
).join("\n\n");
const header = "<!-- sync:summary -->\nstale report\n<!-- /sync:summary -->\n\n";

test("count checks across uneven slices, giving no partial credit", () => {
  const slices = parseChecklist(
    checklist + `\n- [ ] **Partial** Device ${evidence}\n- [ ] First\n- [ ] Second`,
  );
  assert.deepEqual(totals(slices.flatMap((s) => s.checks)), {
    verified: 6,
    total: 9,
    remaining: 3,
    open: 2,
    partial: 1,
    percent: 66.7,
    left: 33.3,
  });
  assert.match(summary(slices), /66\.7% verified · 33\.3% remaining/);
  assert.match(summary(parseChecklist(checklist)), /100\.0% verified · 0\.0% remaining/);
  assert.match(
    summary(parseChecklist(checklist.replaceAll("[x]", "[ ]"))),
    /0\.0% verified · 100\.0% remaining/,
  );
});

test("a malformed or duplicated check cannot silently change the denominator", () => {
  for (const invalid of [
    "- [X] Wrong case",
    "-[ ] Typo",
    "- [x] **Partial** Claim " + evidence,
    "- [ ] Check 0 " + evidence,
  ]) {
    assert.throws(
      () => parseChecklist(checklist + "\n" + invalid),
      /Invalid check|Duplicate check/,
    );
  }
  assert.throws(() => parseChecklist(checklist.split("## 5.")[0]), /six non-empty/);
});

test("verified and partial claims require a local evidence file", () => {
  for (const status of ["[x]", "[ ] **Partial**"]) {
    assert.throws(() => parseChecklist(checklist + "\n- " + status + " claim"), /Missing evidence/);
    assert.throws(
      () => parseChecklist(checklist + "\n- " + status + " [claim](missing-file.md)"),
      /Missing local evidence/,
    );
  }
});

test("regeneration leaves the checklist intact even if a marker moves", () => {
  const before = header + checklist;
  const report = summary(parseChecklist(before));
  const after = updateSummary(before, report);
  assert.equal(after, before.replace("stale report", "\n" + report + "\n"));
  assert.equal(updateSummary(after, report), after);
  assert.throws(() => updateSummary(header + before, report), /summary block/);
  assert.throws(
    () => updateSummary("<!-- sync:summary -->\n" + checklist + "\n<!-- /sync:summary -->", report),
    /summary block/,
  );
});

test("the checked-in report matches the current milestone", () => {
  const source = readFileSync(tracker, "utf8");
  assert.equal(
    updateSummary(source, summary(parseChecklist(source))),
    source,
    "Run pnpm sync:progress --write",
  );
});
