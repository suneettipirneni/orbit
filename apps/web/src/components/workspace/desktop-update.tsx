import { SidebarMenuButton, SidebarMenuItem } from "@orbit/ui/components/ui/sidebar";
import { CircleFadingArrowUp } from "lucide-react";
import { useSyncExternalStore } from "react";

declare global {
  interface Window {
    /** Desktop bridge for updates. */
    orbitUpdates?: { version(): string; restart(): void };
  }
}

function subscribe(change: () => void) {
  window.addEventListener("orbit:update-ready", change);
  return () => window.removeEventListener("orbit:update-ready", change);
}
function version() {
  return window.orbitUpdates?.version() ?? "";
}

export function DesktopUpdate() {
  const target = useSyncExternalStore(subscribe, version);
  if (!target) return null;
  const label = "Restart to update Orbit to " + target;
  return (
    <SidebarMenuItem aria-live="polite">
      <SidebarMenuButton
        tooltip={label}
        aria-label={label}
        className="font-medium text-accent-foreground bg-accent"
        onClick={() => window.orbitUpdates?.restart()}
      >
        <CircleFadingArrowUp aria-hidden="true" />
        <span>Restart to update</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
