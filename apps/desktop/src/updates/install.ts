import { execFile } from "node:child_process";
import { access, constants, mkdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { archive, download, type Release } from "./release.ts";

const run = promisify(execFile);
export const keyFile = "orbit-update.pem";

export async function stageUpdate(
  installed: string,
  cache: string,
  release: Release,
  key: string,
  progress: (percent: number) => void,
  request = fetch,
) {
  await mkdir(cache, { recursive: true, mode: 0o700 });
  const original = await stat(installed);
  if (original.dev !== (await stat(cache)).dev || installed.includes("/AppTranslocation/"))
    throw Error("Move Orbit to Applications before updating.");
  await access(dirname(installed), constants.W_OK);
  const zip = join(cache, archive);
  await rm(zip + ".part", { force: true });
  await download(release, zip, progress, request);
  const staged = join(cache, "Orbit.app");
  await rm(staged, { recursive: true, force: true });
  await run("/usr/bin/ditto", ["-x", "-k", zip, cache]);
  const plist = join(staged, "Contents/Info.plist");
  async function field(name: string) {
    return (await run("/usr/bin/plutil", ["-extract", name, "raw", plist])).stdout.trim();
  }
  if (
    (await field("CFBundleIdentifier")) !== "app.orbitstudy.desktop" ||
    (await field("CFBundleShortVersionString")) !== release.version ||
    (await field("CFBundleExecutable")) !== "Orbit" ||
    (await readFile(join(staged, "Contents/Resources", keyFile), "utf8")) !== key
  )
    throw Error("Unexpected Orbit application.");
  await run("/usr/bin/lipo", ["-verify_arch", "arm64", join(staged, "Contents/MacOS/Orbit")]);
  async function verify() {
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", staged]);
    if ((await stat(installed)).ino !== original.ino) throw Error("Orbit has been replaced.");
    // An ad-hoc signature alone does not identify the signer. Pin the code
    // directory from the authenticated archive while waiting for the user.
    const { stderr } = await run("/usr/bin/codesign", ["-d", "--verbose=4", staged]);
    const hash = /^CDHash=([a-f0-9]+)$/m.exec(stderr)?.[1];
    if (!hash) throw Error("Missing Orbit code signature.");
    return hash;
  }
  const hash = await verify();
  const helper = join(installed, "Contents/Helpers/OrbitSwap");
  return async (relaunch: () => void) => {
    if ((await verify()) !== hash) throw Error("The staged update changed.");
    await run(helper, [installed, staged]);
    try {
      relaunch();
    } catch (error) {
      await run(join(staged, "Contents/Helpers/OrbitSwap"), [installed, staged]);
      throw error;
    }
  };
}
