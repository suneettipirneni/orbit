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
        <strong>
          Orbit
          {switchProfile && <ChevronsUpDown className="brand-switch" />}
        </strong>
        <small>{profile}</small>
      </span>
    </>
  );
  return switchProfile ? (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size="lg"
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
