import { SidebarMenu, SidebarMenuItem, SidebarMenuButton } from "@orbit/ui/components/ui/sidebar";
import { ChevronsUpDown, Orbit } from "lucide-react";

export function SidebarIdentity({
  profile,
  switchProfile,
}: {
  profile: string;
  switchProfile?: () => void;
}) {
  const identity = (
    <>
      <span className="logo">
        <Orbit />
      </span>
      <span className="brand-name">
        <strong>Orbit</strong>
        <small>{profile}</small>
      </span>
      {switchProfile && (
        <ChevronsUpDown className="ml-auto text-muted-foreground group-data-[collapsible=icon]:hidden" />
      )}
    </>
  );
  return switchProfile ? (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size="default"
          aria-label={"Switch profile · " + profile}
          onClick={switchProfile}
          title={"Switch profile · " + profile}
        >
          {identity}
          <span className="sr-only">Switch profile</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  ) : (
    <div className="brand flex min-w-0 items-center gap-2 p-2" title={profile}>
      {identity}
    </div>
  );
}
