import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readLegacyDirectories } from "../legacy-profile/index.ts";

export function transferDirectories(profileFolder: string, profile: string) {
  // Machine paths are per-profile preferences and must not enter collection exports/sync.
  const path = join(profileFolder, "orbit-transfer-directories.json");
  let legacy: ReturnType<typeof readLegacyDirectories> | undefined;
  function read() {
    try {
      const saved: Record<string, unknown> = JSON.parse(readFileSync(path, "utf8"));
      return {
        importDirectory: typeof saved.importDirectory === "string" ? saved.importDirectory : "",
        exportDirectory: typeof saved.exportDirectory === "string" ? saved.exportDirectory : "",
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return (legacy ??= readLegacyDirectories(dirname(profileFolder), profile));
    }
  }
  function remember(kind: "import" | "export", directory: string) {
    const settings = { ...read(), [kind + "Directory"]: directory };
    const temp = path + "." + randomUUID();
    try {
      writeFileSync(temp, JSON.stringify(settings), { flag: "wx", mode: 0o600 });
      renameSync(temp, path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return { read, remember };
}
