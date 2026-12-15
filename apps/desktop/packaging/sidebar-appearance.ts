import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform === "darwin") {
  const output = fileURLToPath(new URL("../dist/orbit-sidebar.node", import.meta.url));
  mkdirSync(dirname(output), { recursive: true });
  // Use Node-API so the same binary works in the development and packaged Electron runtimes.
  execFileSync(
    "xcrun",
    [
      "clang",
      "-bundle",
      "-fobjc-arc",
      "-mmacosx-version-min=13.0",
      "-O2",
      "-undefined",
      "dynamic_lookup",
      "-framework",
      "AppKit",
      "-I",
      join(dirname(process.execPath), "../include/node"),
      fileURLToPath(new URL("../native/SidebarAppearance.m", import.meta.url)),
      "-o",
      output,
    ],
    { stdio: "inherit" },
  );
}
