import { access, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { root } from "@orbit/collection";
import { createHash } from "node:crypto";

type Manifest = {
  name: string;
  version: string;
  license?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

/** Retain notices for production dependency closures, including Vite-bundled packages. */
export async function installThirdPartyNotices(resources: string) {
  const supplemental = new Map<string, string>();
  const noticeRoot = join(root, "apps/desktop/packaging/notices");
  const provenance = await readFile(join(noticeRoot, "sources.json"), "utf8");
  for (const entry of JSON.parse(provenance) as { file: string; sha256: string }[]) {
    const text = await readFile(join(noticeRoot, entry.file), "utf8");
    if (createHash("sha256").update(text).digest("hex") !== entry.sha256)
      throw new Error("Supplemental notice checksum mismatch: " + entry.file);
    supplemental.set(entry.file, text);
  }
  const visited = new Set<string>();
  const notices = new Map<
    string,
    { name: string; version: string; license?: string; texts: { file: string; text: string }[] }
  >();
  async function dependency(from: string, name: string) {
    let directory = from;
    for (;;) {
      const candidate = join(directory, "node_modules", name);
      if (
        await access(join(candidate, "package.json")).then(
          () => true,
          () => false,
        )
      )
        return realpath(candidate);
      const parent = dirname(directory);
      if (parent === directory)
        throw new Error(`Missing production dependency ${name} from ${from}`);
      directory = parent;
    }
  }
  async function visit(directory: string) {
    directory = await realpath(directory);
    if (visited.has(directory)) return;
    visited.add(directory);
    const manifest: Manifest = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    if (!manifest.name.startsWith("@orbit/")) {
      const texts = [];
      for (const file of (await readdir(directory)).sort()) {
        if (!/^(licen[sc]e|notice|copying|ofl)([.-]|$)/i.test(file)) continue;
        const text = await readFile(join(directory, file), "utf8").catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === "EISDIR") return undefined;
            throw error;
          },
        );
        if (text !== undefined) texts.push({ file, text });
      }
      const supplement =
        manifest.name === "@fluent/bundle" && manifest.version === "0.19.1"
          ? "fluent.txt"
          : ["embla-carousel", "embla-carousel-react", "embla-carousel-reactive-utils"].includes(
                manifest.name,
              ) && manifest.version === "8.6.0"
            ? "embla.txt"
            : manifest.name === "react-remove-scroll-bar" && manifest.version === "2.3.8"
              ? "remove-scroll-bar.txt"
              : undefined;
      if (!texts.length && supplement)
        texts.push({ file: "upstream/" + supplement, text: supplemental.get(supplement)! });
      if (manifest.name === "@sqlite.org/sqlite-wasm") {
        const source = await readFile(join(directory, "dist/index.mjs"), "utf8");
        const notice = source.match(/\/\* @preserve[\s\S]*?\*\//)?.[0];
        if (!notice) throw new Error("SQLite embedded attribution not found.");
        texts.push({ file: "dist/index.mjs attribution", text: notice });
        texts.push({ file: "Apache-2.0", text: supplemental.get("fluent.txt")! });
      }
      notices.set(`${manifest.name}@${manifest.version}`, {
        name: manifest.name,
        version: manifest.version,
        license: manifest.license,
        texts,
      });
    }
    for (const name of Object.keys(manifest.dependencies ?? {}))
      await visit(await dependency(directory, name));
    for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
      const resolved = await dependency(directory, name).catch(() => undefined);
      if (resolved) await visit(resolved);
    }
  }
  for (const workspace of [
    "apps/web",
    "apps/api",
    "apps/desktop",
    "packages/collection",
    "packages/anki-core",
    "packages/anki.js",
    "packages/anki-renderer",
    "packages/ui",
  ])
    await visit(join(root, workspace));
  const entries = [...notices.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const text = entries
    .map((entry) =>
      [
        `${entry.name} ${entry.version}`,
        `Declared license: ${entry.license ?? "Not declared"}`,
        ...entry.texts.map(({ file, text }) => `${file}\n${text}`),
      ].join("\n\n"),
    )
    .join("\n\n" + "=".repeat(80) + "\n\n");
  await mkdir(resources, { recursive: true });
  await writeFile(join(resources, "third-party-notice-sources.json"), provenance);
  await writeFile(join(resources, "THIRD_PARTY_NOTICES.txt"), text + "\n");
  const inventory = entries.map(({ name, version, license, texts }) => ({
    name,
    version,
    license,
    noticeFiles: texts.map(({ file }) => file),
  }));
  await writeFile(
    join(resources, "third-party-inventory.json"),
    JSON.stringify(inventory, null, 2) + "\n",
  );
  return inventory;
}
