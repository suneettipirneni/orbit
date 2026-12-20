import { prepareOrbitSync } from "./prepare-orbit-sync.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareFsrs } from "./prepare-fsrs.ts";
import { buildNativeNotices } from "./third-party-notices.ts";
import { prepareBatchOptimization } from "./prepare-batch-optimization.ts";
import { preparePresetRemoval } from "./prepare-preset-removal.ts";

const root = fileURLToPath(new URL("../../packages/anki-core/", import.meta.url));
const cache = join(root, ".cache");
const version = "26.09.4";
const source = join(cache, "anki-" + version);
const archives = [
  {
    url: "https://codeload.github.com/ankitects/anki/tar.gz/refs/tags/" + version,
    hash: "1328f316e7bb32bf56572a7b6cb6aad6f99694c8642719acf4390b0f3f7c7933",
    dir: ".",
  },
  {
    url: "https://codeload.github.com/ankitects/anki-core-i18n/tar.gz/49925703d0e1c2328cae2b7f7ade286ed147976d",
    hash: "17ff545c542cb3c1962ed903d01b1506c114befe44560f347756561fd8a09e49",
    dir: "ftl/core-repo",
  },
  {
    url: "https://codeload.github.com/ankitects/anki-desktop-ftl/tar.gz/8a58eb9663b6f78528198a1be9a72a4896ec2c83",
    hash: "dc7af677b02c337d8634267640bd909c1758d2cdead94c900eddaabe3b618630",
    dir: "ftl/qt-repo",
  },
];
mkdirSync(cache, { recursive: true });
const marker = ".orbit-source-hashes";
const hashes = archives.map((archive) => archive.hash).join("\n");
if (!existsSync(join(source, marker)) || readFileSync(join(source, marker), "utf8") !== hashes) {
  const stage = mkdtempSync(join(cache, "sources-"));
  try {
    const extracted = join(stage, "source");
    for (const archive of archives) {
      const file = join(stage, "archive.tar.gz");
      execFileSync(
        "curl",
        [
          "--fail",
          "--silent",
          "--show-error",
          "--location",
          "--retry",
          "3",
          archive.url,
          "--output",
          file,
        ],
        { stdio: "inherit" },
      );
      if (createHash("sha256").update(readFileSync(file)).digest("hex") !== archive.hash)
        throw Error("Source checksum mismatch for " + archive.url);
      const dest = join(extracted, archive.dir);
      mkdirSync(dest, { recursive: true });
      execFileSync("tar", ["-xf", file, "--strip-components", "1", "-C", dest], {
        stdio: "inherit",
      });
    }
    writeFileSync(join(extracted, marker), hashes);
    // Only replace our generated source cache after all three archives verify.
    rmSync(source, { recursive: true, force: true });
    renameSync(extracted, source);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

const release = !process.argv.includes("--debug");
prepareFsrs(cache);
prepareBatchOptimization(source);
preparePresetRemoval(source);
prepareOrbitSync(source);
// The source archive identifies this commit in its Git pax header. Upstream's
// build runner normally writes it here for version reporting and sync.
const buildHashFile = join(source, "out/buildhash");
if (!existsSync(buildHashFile)) {
  mkdirSync(dirname(buildHashFile), { recursive: true });
  writeFileSync(buildHashFile, "c06370ff");
}
if (process.argv.includes("--prepare-only")) process.exit(0);
const manifest = join(root, "native/Cargo.toml");
execFileSync(
  "cargo",
  ["build", "--locked", "--manifest-path", manifest, ...(release ? ["--release"] : [])],
  {
    env: {
      ...process.env,
      DESCRIPTORS_BIN: join(cache, "descriptors.bin"),
      CARGO_TARGET_DIR: join(root, "native/target"),
    },
    stdio: "inherit",
  },
);
const file =
  process.platform === "darwin"
    ? "liborbit_anki.dylib"
    : process.platform === "win32"
      ? "orbit_anki.dll"
      : "liborbit_anki.so";
const binary = join(root, "dist/orbit-anki.node");
mkdirSync(dirname(binary), { recursive: true });
const stage = mkdtempSync(join(root, "dist", "build-"));
try {
  const fresh = join(stage, "orbit-anki.node");
  copyFileSync(join(root, "native/target", release ? "release" : "debug", file), fresh);
  renameSync(fresh, binary);
  copyFileSync(join(source, "LICENSE"), join(root, "dist/LICENSE.anki"));
  copyFileSync(join(cache, "fsrs-6.6.2/LICENSE"), join(root, "dist/LICENSE.fsrs"));
  copyFileSync(join(source, "CONTRIBUTORS"), join(root, "dist/CONTRIBUTORS.anki"));
  buildNativeNotices(root);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
