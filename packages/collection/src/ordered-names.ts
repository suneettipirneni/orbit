import { foldAnkiName } from "@orbit/anki-renderer/node";

export function orderedNames<T extends { name: string }>(
  items: T[],
  fold: (name: string) => string = foldAnkiName,
): T[] {
  return items
    .map((item) => ({ item, key: Buffer.from(fold(item.name)) }))
    .sort((a, b) => Buffer.compare(a.key, b.key))
    .map((entry) => entry.item);
}
