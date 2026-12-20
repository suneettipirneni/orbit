import { SidebarMenuButton, SidebarMenuItem } from "@orbit/ui/components/ui/sidebar";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  RefreshCw,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { NativeAction } from "@orbit/contracts";

type Entry = readonly [NativeAction, string, LucideIcon];
export const collectionActions: Entry[] = [
  ["import", "Import", ArrowDownToLine],
  ["export", "Export", ArrowUpFromLine],
];
export const accountActions: Entry[] = [
  ["sync", "Sync", RefreshCw],
  ["settings", "Settings", Settings],
];

interface SidebarActionsProps {
  /** Items returned in this page. */
  entries: Entry[];
  /** Dispatches an action to the desktop host. */
  native: (action: NativeAction) => void;
  /** Value in effect when this snapshot was taken. */
  current?: NativeAction;
}

export function SidebarActions({ entries, native, current }: SidebarActionsProps) {
  return entries.map(([action, label, Icon]) => (
    <SidebarMenuItem key={action}>
      <SidebarMenuButton
        size="default"
        data-destination={label}
        tooltip={label}
        aria-label={label}
        isActive={action === current}
        aria-current={action === current ? "page" : undefined}
        onClick={() => native(action)}
      >
        <Icon />
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  ));
}
