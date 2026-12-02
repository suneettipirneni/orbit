import { Archive, PanelsTopLeft } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@orbit/ui/components/ui/sidebar";
export type SettingsSection = "workspace" | "collection";
export function SettingsNavigation({
  section,
  onChange,
}: {
  section: SettingsSection;
  onChange: (section: SettingsSection) => void;
}) {
  return (
    <Sidebar
      collapsible="none"
      role="navigation"
      aria-label="Preferences"
      className="h-auto w-44 shrink-0 self-stretch border-r"
    >
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Preferences</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {(
                [
                  { id: "workspace", label: "Workspace", icon: PanelsTopLeft },
                  { id: "collection", label: "Collection", icon: Archive },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <SidebarMenuItem key={id}>
                  <SidebarMenuButton
                    isActive={section === id}
                    aria-current={section === id ? "page" : undefined}
                    onClick={() => onChange(id)}
                  >
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
