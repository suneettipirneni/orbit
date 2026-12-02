export function textGeometry(
  text: string,
  fs: number,
  scale: number,
  width: number,
  height: number,
) {
  const pixels = fs * height * scale;
  const context =
    typeof OffscreenCanvas === "undefined" ? undefined : new OffscreenCanvas(1, 1).getContext("2d");
  if (context) context.font = `${pixels}px Arial`;
  const lines = text.split("\n");
  return {
    w:
      Math.max(
        1,
        ...lines.map((line) =>
          context ? context.measureText(line).width : line.length * pixels * 0.6,
        ),
      ) / width,
    h: (Math.max(1, lines.length) * pixels * 1.13) / height,
  };
}
export const escapeMaskText = (text: string) =>
  text.replaceAll("\\", "\\\\").replaceAll(":", "\\:");
export const unescapeMaskText = (text: string) => text.replace(/\\([:\\])/g, "$1");
