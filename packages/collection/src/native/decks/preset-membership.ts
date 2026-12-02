import type { CoreCollection } from "@orbit/anki-core";
import { regularDeckNames } from "./branches.ts";

export function presetMembership(core: CoreCollection) {
  const membership = new Map<number, string[]>();
  for (const { id } of regularDeckNames(core)) {
    const deck = core.invoke<{ normal: { configId: string } }>("GetDeck", { did: id });
    const preset = Number(deck.normal.configId);
    membership.set(preset, [...(membership.get(preset) ?? []), id]);
  }
  for (const ids of membership.values()) ids.sort();
  return membership;
}
