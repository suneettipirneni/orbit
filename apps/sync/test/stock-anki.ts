import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { python } from "../../../packages/collection/test/legacy-engine.ts";

// Local developers can run relay tests without installing Anki. An
// explicit interpreter (including the one set by CI) is a promise to
// run the comparison. A broken path must fail, never silently skip it.
const interpreter = process.env.ORBIT_STOCK_ANKI_PYTHON || python;
export const skipStockAnki =
  !process.env.ORBIT_STOCK_ANKI_PYTHON &&
  !existsSync(python) &&
  "Run uv sync --frozen for stock Anki";

export function runStockAnki(script: string, paths: string[], input: unknown) {
  // Python's isolated mode excludes the checkout and user site packages
  // so the reference scheduler comes from the installed Anki wheel.
  return execFileSync(interpreter, ["-I", script, ...paths], {
    input: JSON.stringify(input),
    encoding: "utf8",
  });
}
