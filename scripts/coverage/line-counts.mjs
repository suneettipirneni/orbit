export function lineCounts(files, inventory) {
  // V8 reports Node's stripped TypeScript and the renderer's source-mapped
  // version separately. Credit each original line once. A partial range
  // ("1/2") alone does not qualify as a fully covered line.
  const sources = new Map();
  for (const file of files) {
    const lines = sources.get(file.sourcePath) ?? new Map();
    for (const [number, count] of Object.entries(file.data.lines)) {
      lines.set(number, lines.get(number) || Number(count) > 0);
    }
    sources.set(file.sourcePath, lines);
  }
  const missing = [...inventory].filter((path) => !sources.has(path));
  if (missing.length) throw Error("Missing coverage sources: " + missing.join(", "));
  const totals = new Map();
  for (const [path, lines] of sources) {
    const covered = [...lines.values()].filter(Boolean).length;
    for (const key of [path.split("/").slice(0, 2).join("/"), "total"]) {
      const row = totals.get(key) ?? { covered: 0, total: 0 };
      row.covered += covered;
      row.total += lines.size;
      totals.set(key, row);
    }
  }
  return Object.fromEntries([...totals].sort());
}
