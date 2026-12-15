import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareSeed } from "./test/scheduling/seed.ts";
import { measureNode, reference, summarize } from "./test/scheduling/baseline.ts";

const folder = mkdtempSync(join(tmpdir(), "orbit-stock-grade-"));
try {
  const iterations = 1000;
  const stamp = Date.now();
  const key = randomBytes(32).toString("hex");
  const { plain, paired } = prepareSeed(folder, "fsrs", key);
  const local = join(folder, "local.anki2");
  copyFileSync(plain, local);
  const stock = reference(plain, stamp, iterations);
  console.log(
    JSON.stringify({
      node: process.version,
      anki: stock.version,
      iterations,
      unit: "ms",
      stock: summarize(stock, iterations),
      local: measureNode(local, stamp, iterations, stock.cycle),
      offline: measureNode(paired, stamp, iterations, stock.cycle, key),
    }),
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
