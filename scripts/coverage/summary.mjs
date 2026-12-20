import { readFileSync, writeFileSync } from "node:fs";

const read = (path) =>
  JSON.parse(readFileSync(new URL("../../coverage/" + path, import.meta.url), "utf8"));
const js = read("report/lines.json").total;
function rust(suite) {
  const { count, covered } = read(suite + "/summary.json").data[0].totals.lines;
  return { total: count, covered };
}
const sync = rust("rust");
const native = rust("native");
const add = (a, b) => ({ total: a.total + b.total, covered: a.covered + b.covered });
const combinedRust = add(sync, native);
const summary = {
  "JS and TS": js,
  "Sync Rust": sync,
  "Native Anki bridge": native,
  "Combined Rust": combinedRust,
  "All measured lines": add(js, combinedRust),
};
writeFileSync(
  new URL("../../coverage/summary.json", import.meta.url),
  JSON.stringify(summary, null, 2) + "\n",
);
for (const [label, { covered, total }] of Object.entries(summary)) {
  console.log(label, covered + "/" + total, ((100 * covered) / total).toFixed(2) + "%");
}
