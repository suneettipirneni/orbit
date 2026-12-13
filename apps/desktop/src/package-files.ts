import { app } from "electron";
import { basename, resolve } from "node:path";

const isPackage = (name: string) => /\.(apkg|colpkg|ankipatch|antipatch)$/i.test(name);

export function receivePackageFiles() {
  const files = new Set<string>();
  let importer: ((path: string) => Promise<unknown>) | undefined;
  let current: string | undefined;

  let reportError: ((title: string, error: unknown) => void) | undefined;

  async function drain() {
    if (current) return;
    while (files.size && importer) {
      const open = importer;
      const path = files.values().next().value!;
      files.delete(path);
      current = path;
      try {
        await open(path);
      } catch (error) {
        if (importer === open) reportError?.("Could not open " + basename(path), error);
      } finally {
        current = undefined;
      }
    }
  }

  function enqueue(paths: string[], directory: string) {
    for (const path of paths) {
      if (path.startsWith("-") || !isPackage(path)) continue;
      const absolute = resolve(directory, path);
      if (absolute !== current) files.add(absolute);
    }
    void drain();
  }

  app.on("open-file", (event, path) => {
    if (isPackage(path)) {
      event.preventDefault();
      enqueue([path], process.cwd());
    }
  });
  app.on("second-instance", (_event, argv, directory) => enqueue(argv.slice(1), directory));
  enqueue(process.argv.slice(1), process.cwd());
  return {
    ready(
      open: (path: string) => Promise<unknown>,
      report: (title: string, error: unknown) => void,
    ) {
      importer = open;
      reportError = report;
      void drain();
    },
    suspend() {
      importer = undefined;
    },
  };
}
