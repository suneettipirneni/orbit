import { SidebarMenuButton } from "@orbit/ui/components/ui/sidebar";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { Search } from "lucide-react";

export function FinderTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <SidebarMenuButton
      variant="default"
      className="border border-line bg-surface/80 text-muted-foreground shadow-field"
      tooltip="Search workspace"
      aria-label="Search workspace"
      type="button"
      aria-keyshortcuts={navigator.platform.includes("Mac") ? "Meta+K" : "Control+K"}
      onClick={onOpen}
    >
      <Search />
      <span className="group-data-[collapsible=icon]:sr-only">Search</span>
      <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">
        {navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}
      </Kbd>
    </SidebarMenuButton>
  );
}
