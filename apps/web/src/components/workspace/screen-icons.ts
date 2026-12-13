import {
  Archive,
  ArrowDownToLine,
  ChartNoAxesColumnIncreasing,
  Files,
  Folders,
  History,
  Images,
  Layers2,
  ListFilter,
  RefreshCw,
  Settings,
  Table2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "./navigation";

export const screenIcons: Record<Screen, LucideIcon> = {
  "Deck library": Layers2,
  "Card browser": Table2,
  "Study sets": Folders,
  "Time Machine": History,
  Statistics: ChartNoAxesColumnIncreasing,
  "Note types": Files,
  "Collection media": Images,
  "Collection tools": Wrench,
  Settings: Settings,
  Backups: Archive,
  "Deck builder": ListFilter,
  Import: ArrowDownToLine,
  Sync: RefreshCw,
};
