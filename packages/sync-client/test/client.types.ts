// Compile against the actual public entry. These calls are never run.
// Both synchronous local commands and asynchronous hosts keep inference
// through preload, optimistic projection, settlement and subscriptions.
import {
  createSyncClient,
  defineQueryGroup,
  defineTable,
  createProfileAdapter,
  selectSnapshot,
  type RelayStore,
  type SyncAdapter,
} from "../src/index.ts";

export async function typeContract(adapter: SyncAdapter, store: RelayStore) {
  const client = createSyncClient();
  client.connect(adapter);
  const upload = await client.whenUploaded("a".repeat(24), {
    signal: new AbortController().signal,
  });
  const position: number = upload.cursor;
  // @ts-expect-error Delivery cannot say if the answer won a conflict.
  void upload.accepted;
  void position;
  const collection = {
    local: async () => ({ cursor: 0, pending: 0, conflicts: 0 }),
    step: async () => null,
  };
  createProfileAdapter({ collection });
  // @ts-expect-error Media has to establish its own link before a transfer.
  createProfileAdapter({ collection, media: { step: collection.step } });
  // @ts-expect-error A collection status cannot stand in for an applied page.
  createProfileAdapter({ collection: { ...collection, step: collection.local } });
  const query = {
    key: "deck/1",
    load: async (signal: AbortSignal) => {
      signal.throwIfAborted();
      return { name: "Science", due: 4 };
    },
  };
  // A retry screen may render before there is data. Selectors must handle
  // that case even when the loader itself always returns a populated deck.
  const library = client.preload<{ due: number } | null>({
    key: "library",
    initialErrorValue: null,
    load: async () => ({ due: 4 }),
  });
  // @ts-expect-error The first failed read has no due count.
  void library.getSnapshot().due;
  const deck = client.preload(query);
  await deck.ready;
  const due: number = selectSnapshot(deck, (state) => state.due)();
  // @ts-expect-error A projection must preserve the shape of this deck.
  deck.update((current) => ({ ...current, due: "many" }));
  const saved = await client.mutate(async (name: string) => ({ name, due }), "Optics", {
    optimistic(name) {
      const settle = deck.optimistic((current) => ({ ...current, name }));
      return (receipt) => settle(receipt ? () => receipt : undefined);
    },
  });
  const title: string = saved.name;
  // @ts-expect-error The mutation result must not fall back to any.
  saved.missing();
  const total: number = await client.mutate((n: number) => n + 1, due);
  // @ts-expect-error Only a server decision can supply an accepted verdict.
  await store.apply(1, { id: "id", body: "body", verdict: "provisional" });
  // @ts-expect-error A status snapshot is read-only.
  client.getSnapshot().pending = 0;
  return { title, total };
}

export function queryGroups() {
  const group = defineQueryGroup({ topic: "orders", order: "byKey" });
  group.mutationOptions(["invoice", 7]);
  // @ts-expect-error Independent lanes require a record identity.
  group.mutationOptions();
  // @ts-expect-error Cache keys only accept primitive values.
  group.queryOptions({ key: [{}], load: () => 1 });
  const serial = defineQueryGroup({ topic: "queue" });
  // @ts-expect-error All commands in a serial group share one lane.
  serial.mutationOptions([1]);
}

const products = defineTable<{ id: string; price: number; tags: string[] }>({
  name: "products",
  primaryKey: "id",
  read: () => [],
  subscribe: () => () => {},
});
const prices = products.where("price", "<", 10).orderBy("price").limit(5);
const results: Promise<readonly { id: string }[]> = createSyncClient().read(prices);
void results;
// @ts-expect-error The comparison value must match the selected column.
products.where("price", "=", "10");
// @ts-expect-error Unknown column.
products.where("missing", "=", 1);
// @ts-expect-error Collections have no scalar sort order.
products.orderBy("tags");

const orders = defineTable<{ id: number; paid: boolean; state: "open" | "closed" }>({
  name: "orders",
  primaryKey: "id",
  read: () => [],
});
orders.where("paid", "=", true).where("state", "=", "open");
// @ts-expect-error A boolean has no range operators.
orders.where("paid", ">", false);
// @ts-expect-error Enum comparisons keep their literal union.
orders.where("state", "=", "pending");
