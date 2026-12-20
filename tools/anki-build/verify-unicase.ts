import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const generated = execFileSync("cargo", [
  "run",
  "--locked",
  "--quiet",
  ...(process.argv.includes("--offline") ? ["--offline"] : []),
  "--manifest-path",
  fileURLToPath(new URL("../../packages/anki-core/unicase/Cargo.toml", import.meta.url)),
]);
const shipped = gunzipSync(
  readFileSync(new URL("../../packages/anki-core/unicase/unicase-fold.txt.gz", import.meta.url)),
);
assert.deepEqual(generated, shipped, "Shipped case-fold data differs from pinned unicase output");
console.log(
  JSON.stringify(
    {
      generator: "unicase 2.6.0 public Hash implementation",
      scalarsChecked: 0x110000 - 0x800,
      bytes: generated.length,
      sha256: createHash("sha256").update(generated).digest("hex"),
      match: true,
    },
    null,
    2,
  ),
);
