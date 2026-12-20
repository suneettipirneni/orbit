import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const version = "6.6.2";
const hash = "89836c0a26b347b585b23824034600b69bfc7f0b0112d0cd656791799eb3a717";
const revision = hash + ":retention-candidates-v1";

/** Preserve the upstream optimizer, but apply each candidate to its supplied cards. */
export function prepareFsrs(cache: string) {
  const destination = join(cache, "fsrs-" + version);
  const marker = join(destination, ".orbit-source-hashes");
  if (existsSync(marker) && readFileSync(marker, "utf8") === revision) return;
  const stage = mkdtempSync(join(cache, "fsrs-source-"));
  try {
    const archive = join(stage, "fsrs.crate");
    execFileSync(
      "curl",
      [
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--retry",
        "3",
        `https://static.crates.io/crates/fsrs/fsrs-${version}.crate`,
        "--output",
        archive,
      ],
      { stdio: "inherit" },
    );
    if (createHash("sha256").update(readFileSync(archive)).digest("hex") !== hash)
      throw Error("FSRS source checksum mismatch");
    const source = join(stage, "source");
    mkdirSync(source);
    execFileSync("tar", ["-xf", archive, "--strip-components", "1", "-C", source]);
    const path = join(source, "src/simulation.rs");
    const original = readFileSync(path, "utf8");
    const before = "                cards.clone(),\n            )?;";
    if (original.split(before).length !== 2) throw Error("FSRS optimizer patch no longer matches");
    const after = `                cards.as_ref().map(|cards| {
                    cards.iter().cloned().map(|mut card| {
                        card.desired_retention = desired_retention;
                        card
                    }).collect()
                }),
            )?;`;
    writeFileSync(path, original.replace(before, after));
    writeFileSync(join(source, ".orbit-source-hashes"), revision);
    rmSync(destination, { recursive: true, force: true });
    renameSync(source, destination);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
