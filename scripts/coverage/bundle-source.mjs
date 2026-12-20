// Playwright can lose script text on navigation while retaining V8 ranges.
// Recover only content-hashed Vite chunks with an exact UTF-16 length match.
// Stable entry names always require the captured text for comparison.
export function bundleSource(entry, asset, built) {
  if (entry.source === built) return built;
  const script = entry.functions?.[0]?.ranges[0];
  if (
    entry.source === undefined &&
    /\/assets\/[\w-]+-[\w-]{8}\.js$/.test(asset) &&
    script?.startOffset === 0 &&
    script.endOffset === built.length
  )
    return built;
  throw Error("Bundle changed during coverage collection: " + asset);
}
