import { buildReviewerAssets } from "./reviewer-assets.ts";

import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

if (process.platform === "darwin" && spawnSync("xcrun", ["--find", "clang"]).status === 0) {
  const output = new URL("../dist/", import.meta.url);
  await mkdir(output, { recursive: true });
  const scratch = await mkdtemp(fileURLToPath(new URL(".unicase-", output)));
  try {
    const data = await readFile(
      new URL("../src/node/package/unicase-fold.txt.gz", import.meta.url),
    );
    const folds = gunzipSync(data)
      .toString("utf8")
      .trimEnd()
      .split("\n")
      .map((line) => {
        const [scalar, ...expansion] = Array.from(line, (c) => c.codePointAt(0)!);
        if (!expansion.length || expansion.length > 3) throw Error("Unexpected Unicode case fold.");
        return { scalar, expansion };
      })
      .sort((a, b) => a.scalar - b.scalar);
    const rows = folds.map(({ scalar, expansion }) => `{${scalar}, {${expansion.join(",")}}}`);
    await writeFile(
      join(scratch, "fold-table.h"),
      `static const Fold folds[] = {\n${rows.join(",\n")}\n};\n`,
    );
    const dylib = `orbit-unicase-${process.arch}.dylib`;
    execFileSync(
      "xcrun",
      [
        "--sdk",
        "macosx",
        "clang",
        "-std=c11",
        "-O2",
        "-dynamiclib",
        "-mmacosx-version-min=11.0",
        "-arch",
        process.arch === "arm64" ? "arm64" : "x86_64",
        "-I",
        scratch,
        join(import.meta.dirname, "unicase.c"),
        "-o",
        join(scratch, dylib),
      ],
      { stdio: "inherit" },
    );
    await rename(join(scratch, dylib), new URL(dylib, output));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

await buildReviewerAssets();
