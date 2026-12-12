import { SidebarMenuButton, SidebarMenuItem } from "@orbit/ui/components/ui/sidebar";
import { screenIcons } from "./screen-icons";
import type { Screen } from "./navigation";

export function SidebarLink({
  screen,
  active,
  navigate,
}: {
  screen: Screen;
  active: boolean;
  navigate: (screen: Screen) => void;
}) {
  const Icon = screenIcons[screen];
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="default"
        data-destination={screen}
        tooltip={screen}
        aria-label={screen}
        isActive={active}
        aria-current={active ? "page" : undefined}
        onClick={() => navigate(screen)}
      >
        <Icon />
        <span>{screen}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
