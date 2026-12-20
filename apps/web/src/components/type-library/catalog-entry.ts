import type { CatalogType } from "@orbit/contracts";
export interface CatalogEntry {
  /** Discriminator used to interpret this catalog entry. */
  type: CatalogType;
  /** Zero-based position in the containing list. */
  index: number;
}
export const entryKey = ({ type, index }: CatalogEntry) => type.id + "-" + index;
