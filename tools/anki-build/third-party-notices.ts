import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, basename } from "node:path";

interface Package {
  /** Identifier for this package. */
  id: string;
  /** Name identifying this package. */
  name: string;
  /** Resolved version of this dependency. */
  version: string;
  /** SPDX license expression from the package manifest. */
  license: string | null;
  /** Path to the license text supplied by the package. */
  license_file: string | null;
  /** Location of the Cargo manifest. */
  manifest_path: string;
  /** Repository hosting the package source. */
  repository: string | null;
  /** Registry or Git origin reported by Cargo. */
  source: string | null;
}
interface Metadata {
  /** Packages discovered by Cargo. */
  packages: Package[];
  /** Resolved dependency graph for the build. */
  resolve: {
    root: string;
    nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[];
  };
}
const noticeName =
  /^(licen[sc]es?|copying|notice|authors|copyright|ofl|lgpl|gpl|mpl|apache|mit)([._-]|$)/i;

export function buildNativeNotices(root: string) {
  const noticeRoot = join(root, "notices");
  const provenance = readFileSync(join(noticeRoot, "sources.json"), "utf8");
  const supplemental = new Map<string, { file: string; text: string }[]>();
  for (const entry of JSON.parse(provenance) as {
    name: string;
    version: string;
    sources: { file: string; url: string; sha256: string }[];
  }[]) {
    supplemental.set(
      entry.name + "@" + entry.version,
      entry.sources.map((source) => {
        const text = readFileSync(join(noticeRoot, source.file), "utf8");
        if (createHash("sha256").update(text).digest("hex") !== source.sha256)
          throw new Error("Native notice checksum mismatch: " + source.file);
        return { file: source.url, text };
      }),
    );
  }
  const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(/^host: (.+)$/m)?.[1];
  if (!host) throw new Error("Cannot determine the native attribution target.");
  const metadata: Metadata = JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--locked",
        "--offline",
        "--filter-platform",
        host,
        "--format-version",
        "1",
        "--manifest-path",
        join(root, "Cargo.toml"),
      ],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    ),
  );
  const graph = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const included = new Set<string>();
  function visit(id: string) {
    if (included.has(id)) return;
    included.add(id);
    for (const dependency of graph.get(id)?.deps ?? [])
      if (dependency.dep_kinds.some((kind) => kind.kind !== "dev")) visit(dependency.pkg);
  }
  visit(metadata.resolve.root);
  function readNotice(path: string, file: string): { file: string; text: string }[] {
    const entry = statSync(path);
    if (entry?.isDirectory())
      return readdirSync(path).flatMap((child) =>
        readNotice(join(path, child), file + "/" + child),
      );
    if (!entry?.isFile()) return [];
    return [{ file, text: readFileSync(path, "utf8") }];
  }
  const entries = metadata.packages
    .filter((entry) => included.has(entry.id) && entry.id !== metadata.resolve.root)
    .map((entry) => {
      const directory = dirname(entry.manifest_path);
      let texts = readdirSync(directory)
        .filter((file) => noticeName.test(file))
        .flatMap((file) => readNotice(join(directory, file), file));
      if (entry.license_file && !texts.some((text) => text.file === basename(entry.license_file!)))
        texts.push(...readNotice(entry.license_file, basename(entry.license_file)));
      if (!texts.length && !entry.source && entry.name.startsWith("anki")) {
        let parent = dirname(directory);
        while (parent.startsWith(join(root, ".cache"))) {
          const license = join(parent, "LICENSE");
          if (existsSync(license)) {
            texts = readNotice(license, "Anki/LICENSE");
            break;
          }
          parent = dirname(parent);
        }
      }
      if (!texts.length) texts = supplemental.get(entry.name + "@" + entry.version) ?? [];
      return {
        name: entry.name,
        version: entry.version,
        license: entry.license,
        repository: entry.repository,
        texts,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  const output = join(root, "dist");
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, "third-party-native-sources.json"), provenance);
  writeFileSync(
    join(output, "THIRD_PARTY_NOTICES.native.txt"),
    entries
      .map((entry) =>
        [
          entry.name + " " + entry.version,
          "Declared license: " + entry.license,
          ...entry.texts.map((text) => text.file + "\n" + text.text),
        ].join("\n\n"),
      )
      .join("\n\n" + "=".repeat(80) + "\n\n") + "\n",
  );
  const inventory = entries.map(({ texts, ...entry }) => ({
    ...entry,
    noticeFiles: texts.map((text) => text.file),
  }));
  writeFileSync(
    join(output, "third-party-native-inventory.json"),
    JSON.stringify(
      { target: host, includesBuildDependencies: true, packages: inventory },
      null,
      2,
    ) + "\n",
  );
  return inventory;
}
