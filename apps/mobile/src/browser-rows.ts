import type { CardPage, CardRow } from "@orbit/study-sync/browser";

// Keep completed blocks shared between React snapshots. A search page
// can be short when a matching card was deleted, so pack by visible row.
const blockSize = 256;
export type BrowserRows = { blocks: CardRow[][]; length: number; total: number };

export function appendRows(page: CardPage, previous?: BrowserRows): BrowserRows {
  const length = previous?.length ?? 0;
  const blocks = previous ? previous.blocks.slice() : [];
  let offset = 0;
  const used = length % blockSize;
  if (used && page.rows.length) {
    offset = Math.min(blockSize - used, page.rows.length);
    blocks[blocks.length - 1] = blocks[blocks.length - 1].concat(page.rows.slice(0, offset));
  }
  for (; offset < page.rows.length; offset += blockSize) {
    blocks.push(page.rows.slice(offset, offset + blockSize));
  }
  return { blocks, length: length + page.rows.length, total: page.total };
}

export function browserItem(data: BrowserRows, index: number) {
  return data.blocks[Math.floor(index / blockSize)]?.[index % blockSize];
}

export function browserCount(data: BrowserRows) {
  return data.length;
}
