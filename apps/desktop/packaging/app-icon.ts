import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { root } from "@orbit/collection";

export async function installAppIcon(staging: string, resources: string) {
  const iconset = join(staging, "Orbit.iconset");
  await mkdir(iconset);
  const master = join(staging, "orbit.png");
  execFileSync("xcrun", [
    "swift",
    "-module-cache-path",
    join(staging, "swift-modules"),
    join(root, "apps/desktop/packaging/render-icon.swift"),
    join(root, "apps/desktop/packaging/icon.svg"),
    master,
  ]);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const name = "icon_" + size + "x" + size + (scale === 2 ? "@2x" : "") + ".png";
      execFileSync("sips", [
        "-z",
        String(size * scale),
        String(size * scale),
        master,
        "--out",
        join(iconset, name),
      ]);
    }
  }
  execFileSync("iconutil", ["-c", "icns", "-o", join(resources, "Orbit.icns"), iconset]);
}
