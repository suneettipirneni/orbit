import {
  Archive,
  ArrowDownToLine,
  ChartNoAxesColumnIncreasing,
  Files,
  Images,
  Layers2,
  ListFilter,
  RefreshCw,
  Settings2,
  Table2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "./navigation";

export const screenIcons: Record<Screen, LucideIcon> = {
  "Deck library": Layers2,
  "Card browser": Table2,
  Statistics: ChartNoAxesColumnIncreasing,
  "Note types": Files,
  "Collection media": Images,
  "Collection tools": Wrench,
  Settings: Settings2,
  Backups: Archive,
  "Deck builder": ListFilter,
  Import: ArrowDownToLine,
  Sync: RefreshCw,
};
