import { copyRuntimeDependency } from "./runtime-dependencies.ts";
import { constants } from "node:fs";
import { cp, mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { root } from "@orbit/collection";

export async function copy(source: string, target: string) {
  await cp(source, target, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (path) => basename(path) !== "__pycache__" && !/\.py[co]?$/.test(path),
  });
}

export async function installRuntime(app: string, version: string) {
  await mkdir(app, { recursive: true });
  await writeFile(
    join(app, "package.json"),
    JSON.stringify({
      name: "orbit",
      productName: "Orbit",
      type: "module",
      version,
      main: "apps/desktop/src/main.mjs",
    }),
  );
  for (const path of [
    "apps/desktop/src",
    "apps/sync/enroll.ts",
    "apps/sync/join.ts",
    "packages/study-sync/src/provision",
    "apps/sync/cloudflare/enrollment.ts",
    "apps/sync/pairing",
    "apps/desktop/dist/orbit-sidebar.node",
    "apps/web/dist",
    "apps/api/src",
    "apps/api/package.json",
    "packages/contracts/src",
    "packages/contracts/package.json",
    "packages/collection/src",
    "packages/collection/package.json",
    "packages/study-sync/src/home",
    "packages/study-sync/src/shelf.ts",
    "packages/study-sync/package.json",
    "packages/sync-client/src",
    "packages/sync-client/package.json",
    "packages/anki-core/package.json",
    "packages/anki-core/patches/strip-replica.sql",
    "packages/anki.js/package.json",
    "packages/anki.js/src",
    "packages/anki-core/dist",
    "packages/anki-renderer/dist/reviewer",
    "packages/anki-renderer/src/node",
    "packages/anki-renderer/src/scheduling",
    "packages/anki-renderer/package.json",
    "packages/anki-unicase/package.json",
    "packages/anki-unicase/unicase-fold.txt.gz",
    "packages/anki-unicase/unicase-LICENSE.txt",
    `packages/anki-unicase/dist/orbit-unicase-${process.arch}.dylib`,
    "packages/anki-renderer/frame",
  ])
    await copy(join(root, path), join(app, path));
  for (const name of [
    "@zip.js/zip.js",
    "@sqlite.org/sqlite-wasm",
    "@fluent/bundle",
    "@noble/hashes",
    "character-entities-html4",
  ]) {
    await copy(
      await realpath(join(root, "packages/anki-renderer/node_modules", name)),
      join(app, "node_modules", name),
    );
  }
  await copy(
    await realpath(join(root, "apps/api/node_modules/@imagemagick/magick-wasm")),
    join(app, "node_modules/@imagemagick/magick-wasm"),
  );
  await copyRuntimeDependency(
    "quickjs-emscripten",
    join(root, "packages/anki-renderer"),
    join(app, "node_modules"),
    copy,
  );
  const scope = join(app, "node_modules/@orbit");
  await mkdir(scope, { recursive: true });
  for (const name of [
    "api",
    "collection",
    "contracts",
    "anki-core",
    "anki.js",
    "anki-renderer",
    "anki-unicase",
    "study-sync",
    "sync-client",
  ]) {
    await symlink("../../" + (name === "api" ? "apps/" : "packages/") + name, join(scope, name));
  }
}
