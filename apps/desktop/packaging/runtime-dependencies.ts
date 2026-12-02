import { createRequire } from "node:module";
import { readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Copy a runtime dependency's full declared closure, including its WASM assets. */
export async function copyRuntimeDependency(
  name: string,
  from: string,
  destination: string,
  copy: (source: string, target: string) => Promise<void>,
  seen = new Map<string, string>(),
) {
  const require = createRequire(join(from, "package.json"));
  let source = dirname(await realpath(require.resolve(name)));
  let manifest = "";
  while (true) {
    const candidate = join(source, "package.json");
    try {
      if (JSON.parse(await readFile(candidate, "utf8")).name === name) {
        manifest = candidate;
        break;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const parent = dirname(source);
    if (parent === source) throw Error(`Cannot locate package manifest: ${name}`);
    source = parent;
  }
  const previous = seen.get(name);
  if (previous) {
    if (previous !== manifest) throw Error(`Conflicting packaged runtime dependency: ${name}`);
    return;
  }
  seen.set(name, manifest);
  const metadata = JSON.parse(await readFile(manifest, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  await copy(source, join(destination, name));
  for (const dependency of Object.keys(metadata.dependencies ?? {}))
    await copyRuntimeDependency(dependency, source, destination, copy, seen);
}
