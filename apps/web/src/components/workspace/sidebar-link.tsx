import { SidebarMenuButton, SidebarMenuItem } from "@orbit/ui/components/ui/sidebar";
import { screenIcons } from "./screen-icons";
import type { Screen } from "./navigation";

const preload: Partial<Record<Screen, () => Promise<unknown>>> = {
  "Card browser": () => import("../card-browser/card-browser"),
  "Study sets": () => import("../study-sets/study-set-library"),
  "Time Machine": () => import("../time-machine/time-machine"),
  Statistics: () => import("../statistics/statistics"),
  "Note types": () => import("../type-library/type-library"),
};

interface SidebarLinkProps {
  /** Active workspace destination. */
  screen: Screen;
  /** Whether this view currently owns interaction. */
  active: boolean;
  /** Navigates to the requested destination. */
  navigate: (screen: Screen) => void;
}

export function SidebarLink({ screen, active, navigate }: SidebarLinkProps) {
  const Icon = screenIcons[screen];
  function prepare() {
    void preload[screen]?.().catch(() => {});
  }
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="default"
        data-destination={screen}
        tooltip={screen}
        aria-label={screen}
        isActive={active}
        aria-current={active ? "page" : undefined}
        onPointerEnter={prepare}
        onFocus={prepare}
        onClick={() => navigate(screen)}
      >
        <Icon />
        <span>{screen}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
