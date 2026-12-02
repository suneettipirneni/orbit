import type { CatalogType } from "@orbit/contracts";
export interface CatalogEntry {
  type: CatalogType;
  index: number;
}
export const entryKey = ({ type, index }: CatalogEntry) => type.id + "-" + index;
