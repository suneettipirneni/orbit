import { SidebarMenu, SidebarMenuItem, SidebarMenuButton } from "@orbit/ui/components/ui/sidebar";
import { ChevronsUpDown, Orbit } from "lucide-react";

interface SidebarIdentityProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Opens the selected profile. */
  switchProfile?: () => void;
}

export function SidebarIdentity({ profile, switchProfile }: SidebarIdentityProps) {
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
    <div className="brand flex h-11 min-w-0 items-center gap-1.5 pl-1" title={profile}>
      {identity}
    </div>
  );
}
