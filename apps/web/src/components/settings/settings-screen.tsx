import { CardNetworkControl } from "./card-network";
import { CustomSchedulingControl } from "./custom-scheduling";
import { useState } from "react";
import { SettingsNavigation, type SettingsSection } from "./settings-navigation";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { StudyPreferenceControl } from "./study-preferences";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Archive, ArrowUpRight, Cloud, PanelsTopLeft, Settings2, UserRound } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { WorkspacePath } from "../workspace/workspace-path";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { request } from "../../lib/api";
import { BackupSettingsControl } from "../backups/backup-settings";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { SyncSettingsDialog } from "../sync/sync-settings-dialog";
import { useSyncActivity } from "../sync/use-sync-activity";
import { SettingsRow } from "./settings-row";

const syncOverview = () => request("syncOverview", {});
const backupOverview = () => request("listBackups", {});

export function SettingsScreen({
  profile,
  revision,
  collapsed,
  toggle,
  refresh,
  profiles,
}: {
  profile: string;
  revision: number;
  collapsed: boolean;
  toggle: () => void;
  refresh: () => void;
  profiles: () => void;
}) {
  const [section, setSection] = useState<SettingsSection>("workspace");
  const sync = useBrowserDetails(syncOverview, profile, revision);
  const backups = useBrowserDetails(backupOverview, profile, revision);
  const activity = useSyncActivity();
  const info = sync.fields;
  const policy = backups.fields?.retention;
  return (
    <section className="content settings-screen @container">
      <WorkspacePath title="Settings" />
      <header className="mt-7 mb-7 max-w-[960px]">
        <ScreenTitle>Preferences</ScreenTitle>
        <p className="mt-1 text-control text-muted-foreground">
          Workspace and collection settings for {profile}.
        </p>
      </header>
      <div className="flex min-h-[480px] max-w-[960px] gap-8">
        <SettingsNavigation section={section} onChange={setSection} />
        {section === "workspace" && (
          <section aria-label="Workspace preferences" className="min-w-0 flex-1">
            <div>
              <h2 className="text-sm font-semibold">Workspace</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Your profile and navigation layout.
              </p>
            </div>
            <div className="mt-4 min-w-0 divide-y divide-border">
              <SettingsRow icon={UserRound} label="Active profile" value={profile}>
                <Button variant="secondary" onClick={profiles}>
                  Switch profile… <ArrowUpRight aria-hidden="true" />
                </Button>
              </SettingsRow>
              <SettingsRow
                icon={PanelsTopLeft}
                label="Sidebar"
                value="Expanded navigation or a compact rail."
              >
                <ViewSwitch
                  label="Sidebar layout"
                  value={collapsed}
                  options={[
                    { label: "Expanded", value: false },
                    { label: "Rail", value: true },
                  ]}
                  onChange={(value) => {
                    if (value !== collapsed) toggle();
                  }}
                />
              </SettingsRow>
            </div>
          </section>
        )}
        {section === "collection" && (
          <section aria-label="Collection preferences" className="min-w-0 flex-1">
            <div>
              <h2 className="text-sm font-semibold">Collection</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Sync, recovery, and study timing.
              </p>
            </div>
            <div className="mt-4 min-w-0 divide-y divide-border">
              <SettingsRow
                icon={Cloud}
                label="Sync"
                value={
                  info &&
                  [info.server, info.automatic ? "Automatic sync on" : "Automatic sync off"].join(
                    " · ",
                  )
                }
              >
                {info ? (
                  <SyncSettingsDialog
                    profile={profile}
                    info={info}
                    disabled={
                      !activity.data || activity.data.collectionActive || activity.data.mediaActive
                    }
                    refresh={refresh}
                  />
                ) : (
                  <span role={sync.error ? "alert" : "status"}>{sync.error || "Loading…"}</span>
                )}
              </SettingsRow>
              <SettingsRow
                icon={Archive}
                label="Backups"
                value={
                  policy &&
                  `${policy.daily} daily · ${policy.weekly} weekly · ${policy.monthly} monthly`
                }
              >
                {policy ? (
                  <BackupSettingsControl
                    profile={profile}
                    settings={policy}
                    refresh={refresh}
                    standalone
                  />
                ) : (
                  <span role={backups.error ? "alert" : "status"}>
                    {backups.error || "Loading…"}
                  </span>
                )}
              </SettingsRow>
              <SettingsRow
                icon={Settings2}
                label="Study preferences"
                value="Day boundary and learn ahead limit"
              >
                <StudyPreferenceControl profile={profile} refresh={refresh} />
              </SettingsRow>
              <SettingsRow
                icon={Settings2}
                label="Custom scheduling"
                value="JavaScript rules across every deck in this collection."
              >
                <CustomSchedulingControl profile={profile} refresh={refresh} />
              </SettingsRow>
              <SettingsRow
                icon={Settings2}
                label="Card network access"
                value="Allow card scripts to contact only approved HTTPS domains."
              >
                <CardNetworkControl profile={profile} refresh={refresh} />
              </SettingsRow>
              {activity.error && (
                <Alert variant="destructive">
                  <AlertDescription>{activity.error}</AlertDescription>
                </Alert>
              )}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
