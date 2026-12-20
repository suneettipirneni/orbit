export function requireFilename(name: string) {
  if (!name || name === "." || name === ".." || /[/\\]/.test(name))
    throw new Error("Supply a collection media filename.");
}
