import { keyFile } from "../src/updates/install.ts";
import { createPublicKey } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { buildClozeHelper } from "./cloze-helper.ts";
import { installThirdPartyNotices } from "./third-party-notices.ts";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { access, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { root } from "@orbit/collection";
import { installAppIcon } from "./app-icon.ts";
import { copy, installRuntime } from "./runtime.ts";

/** Stage below the destination so installing and rolling back use atomic renames. */
export async function packageMacOS(output: string) {
  if (process.platform !== "darwin") throw new Error("Build the macOS application on a Mac.");
  const executable: string = createRequire(import.meta.url)("electron");
  const electron = dirname(dirname(dirname(executable)));
  const destination = join(output, "Orbit.app");
  const version = JSON.parse(
    await readFile(join(root, "apps/desktop/package.json"), "utf8"),
  ).version;
  const builtAt = new Date();
  // CFBundleVersion has three numeric components. Keep local builds distinguishable
  // in the native About panel even when the marketing version stays the same.
  const buildDay = Math.floor((builtAt.getTime() - Date.UTC(2026, 0, 1)) / 86_400_000) + 1;
  const buildNumber = [buildDay, builtAt.getUTCHours(), builtAt.getUTCMinutes()].join(".");
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".package-"));
  const bundle = join(staging, "Orbit.app");
  const contents = join(bundle, "Contents");
  const resources = join(contents, "Resources");
  const info = join(contents, "Info.plist");
  const identifier = "app.orbitstudy.desktop";
  const documents = [
    { CFBundleTypeName: "Orbit study set", CFBundleTypeExtensions: ["ankipatch", "antipatch"] },
    { CFBundleTypeName: "Anki deck package", CFBundleTypeExtensions: ["apkg"] },
    { CFBundleTypeName: "Anki collection package", CFBundleTypeExtensions: ["colpkg"] },
  ].map((type) => ({ ...type, CFBundleTypeRole: "Viewer", LSHandlerRank: "Alternate" }));

  try {
    await copy(electron, bundle);
    if (process.env.ORBIT_UPDATE_PUBLIC_KEY) {
      const key = createPublicKey(process.env.ORBIT_UPDATE_PUBLIC_KEY);
      if (key.asymmetricKeyType !== "ed25519") throw Error("Expected an Ed25519 update key.");
      await writeFile(join(resources, keyFile), key.export({ type: "spki", format: "pem" }));
      await mkdir(join(contents, "Helpers"), { recursive: true });
      execFileSync("xcrun", [
        "clang",
        "-O2",
        "-mmacosx-version-min=13.0",
        join(root, "apps/desktop/native/SwapUpdate.c"),
        "-o",
        join(contents, "Helpers/OrbitSwap"),
      ]);
    }
    await installRuntime(join(resources, "app"), version);
    await installThirdPartyNotices(resources);
    await copy(join(root, "licenses"), join(resources, "licenses"));
    await installAppIcon(staging, resources);
    buildClozeHelper(join(contents, "Helpers", "OrbitCloze"));
    await copy(
      join(root, "apps/web/node_modules/lucide-react/LICENSE"),
      join(resources, "LICENSE.lucide"),
    );
    for (const name of ["LICENSE", "LICENSES.chromium.html"])
      await copy(join(dirname(electron), name), join(resources, name));
    for (const [key, value] of Object.entries({
      CFBundleIconFile: "Orbit.icns",
      CFBundleName: "Orbit",
      CFBundleDisplayName: "Orbit",
      CFBundleExecutable: "Orbit",
      CFBundleIdentifier: identifier,
      CFBundleShortVersionString: version,
      CFBundleVersion: buildNumber,
      LSApplicationCategoryType: "public.app-category.education",
      NSCameraUsageDescription: "Scan an Orbit pairing code from your other device.",
      NSMicrophoneUsageDescription: "Record audio for your flashcards.",
    }))
      execFileSync("plutil", ["-replace", key, "-string", value, info]);
    execFileSync("plutil", [
      "-replace",
      "CFBundleDocumentTypes",
      "-json",
      JSON.stringify(documents),
      info,
    ]);
    await rename(join(contents, "MacOS", basename(executable)), join(contents, "MacOS/Orbit"));
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
    execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
    const previous = await access(destination).then(
      () => true,
      () => false,
    );
    if (previous) {
      const id = execFileSync(
        "plutil",
        ["-extract", "CFBundleIdentifier", "raw", join(destination, "Contents/Info.plist")],
        { encoding: "utf8" },
      ).trim();
      if (id !== identifier) throw new Error("Another application occupies " + destination);
      await rename(destination, join(staging, "previous.app"));
    }
    try {
      await rename(bundle, destination);
    } catch (error) {
      if (previous) await rename(join(staging, "previous.app"), destination);
      throw error;
    }
    console.log(`${destination} · ${version} (${buildNumber})`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
if (import.meta.main) await packageMacOS(join(root, "apps/desktop/dist"));
