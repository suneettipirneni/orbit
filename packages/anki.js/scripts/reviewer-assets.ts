import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

// The published distribution contains the compiled reviewer and MathJax font tree.
// Only these static assets are delivered to the renderer.
const release =
  "https://files.pythonhosted.org/packages/94/0b/0da26e147a726e911203e8ac828cd89464d2238df37b38f8646243b34cae/aqt-26.9.4-py3-none-any.whl";
const digest = "773e24856fcc6f0500de8f3e941eb4945e63ba8400250a7fb941fd88823205bc";
const cacheDir = fileURLToPath(new URL("../node_modules/.cache/orbit-reviewer/", import.meta.url));
const cachePath = join(cacheDir, digest);
function verified(data: Buffer) {
  if (createHash("sha256").update(data).digest("hex") !== digest)
    throw Error("Anki reviewer distribution checksum mismatch.");
  return data;
}
async function distribution() {
  if (process.env.ORBIT_ANKI_REVIEWER_WHEEL)
    return verified(await readFile(process.env.ORBIT_ANKI_REVIEWER_WHEEL));
  try {
    return verified(await readFile(cachePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const response = await fetch(release);
  if (!response.ok) throw Error("Could not download Anki reviewer assets: " + response.status);
  const data = verified(Buffer.from(await response.arrayBuffer()));
  await mkdir(cacheDir, { recursive: true });
  const temp = await mkdtemp(join(cacheDir, "download-"));
  try {
    await writeFile(join(temp, "release"), data);
    await rename(join(temp, "release"), cachePath);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return data;
}
async function buildReviewerAssets() {
  const root = fileURLToPath(new URL("../dist/reviewer/", import.meta.url));
  const archive = new ZipReader(new Uint8ArrayReader(await distribution()));
  try {
    for (const entry of await archive.getEntries()) {
      const path =
        /^_aqt\/data\/web\/(css\/reviewer\.css|js\/(?:reviewer\.js|mathjax\.js|vendor\/mathjax\/[\w./-]+))$/.exec(
          entry.filename,
        )?.[1];
      if (!path || entry.directory || path.split("/").includes("..")) continue;
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(
        target,
        await entry.getData(new Uint8ArrayWriter(), { checkSignature: true }),
      );
    }
  } finally {
    await archive.close();
  }
}

await buildReviewerAssets();
