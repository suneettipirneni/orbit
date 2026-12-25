import { SidebarMenuButton } from "@orbit/ui/components/ui/sidebar";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { Search } from "lucide-react";

interface FinderTriggerProps {
  /** Handles the open event. */
  onOpen: () => void;
}

export function FinderTrigger({ onOpen }: FinderTriggerProps) {
  return (
    <SidebarMenuButton
      variant="default"
      className="rounded-control bg-ink/[0.035] text-muted-foreground hover:bg-ink/[0.06] hover:text-ink"
      tooltip="Search workspace"
      type="button"
      aria-keyshortcuts={navigator.platform.includes("Mac") ? "Meta+K" : "Control+K"}
      onClick={onOpen}
    >
      <Search />
      <span className="truncate group-data-[collapsible=icon]:sr-only">Search workspace</span>
      <Kbd className="ml-auto shrink-0 border-0 bg-transparent px-0 text-muted-foreground shadow-none group-data-[collapsible=icon]:hidden">
        {navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}
      </Kbd>
    </SidebarMenuButton>
  );
}
