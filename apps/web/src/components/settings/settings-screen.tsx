import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { AccountSettings } from "./account-settings";
import { AppearanceControl } from "./appearance-control";
import { CardNetworkControl } from "./card-network";
import { CustomSchedulingControl } from "./custom-scheduling";
import { useState } from "react";
import { SettingsNavigation, type SettingsSection } from "./settings-navigation";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { StudyPreferenceControl } from "./study-preferences";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  Archive,
  ArrowUpRight,
  Cloud,
  PanelLeft,
  Clock3,
  Code2,
  Globe,
  UserRound,
} from "lucide-react";
import { Button } from "@orbit/ui/button";
import { WorkspacePath } from "../workspace/workspace-path";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { request } from "../../lib/api";
import { nativeSidebar } from "../../lib/window-controls";
import { BackupSettingsControl } from "../backups/backup-settings";
import { SyncSettingsDialog } from "../sync/sync-settings-dialog";
import { useSyncActivity } from "../sync/use-sync-activity";
import { SettingsRow } from "./settings-row";

const syncOverview = (_: unknown, signal?: AbortSignal) => request("syncOverview", {}, signal);
const backupOverview = (_: unknown, signal?: AbortSignal) => request("listBackups", {}, signal);

interface SettingsScreenProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Version used to detect changes to the settings screen. */
  revision: number;
  /** Whether the contents are folded away. */
  collapsed: boolean;
  /** Switches the current selection or visibility. */
  toggle: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Opens profile management. */
  profiles: () => void;
}

export function SettingsScreen({
  profile,
  revision,
  collapsed,
  toggle,
  refresh,
  profiles,
}: SettingsScreenProps) {
  const [section, setSection] = useState<SettingsSection>("workspace");
  const sync = useAsyncRead(syncOverview, profile, revision);
  const backups = useAsyncRead(backupOverview, profile, revision);
  const activity = useSyncActivity();
  const info = sync.data;
  const policy = backups.data?.retention;
  return (
    <section className="content settings-screen @container">
      <WorkspacePath title="Settings" />
      <header className="sr-only">
        <ScreenTitle>Preferences</ScreenTitle>
      </header>
      <div className="settings-layout">
        <SettingsNavigation section={section} onChange={setSection} />
        {section === "account" && (
          <AccountSettings profile={profile} orbit={activity.data?.orbit ?? info?.orbit} />
        )}
        {section === "workspace" && (
          <section aria-label="Workspace preferences" className="min-w-0 flex-1">
            <h2 className="text-object">Workspace</h2>
            <AppearanceControl />
            <div className="settings-rows">
              <SettingsRow icon={UserRound} label="Active profile" value={profile}>
                <Button variant="secondary" onClick={profiles}>
                  Switch profile… <ArrowUpRight aria-hidden="true" />
                </Button>
              </SettingsRow>
              <SettingsRow
                icon={PanelLeft}
                tone="violet"
                label="Sidebar"
                value={nativeSidebar ? "Show or hide the sidebar." : "Show labels or just icons."}
              >
                <ViewSwitch
                  label="Sidebar layout"
                  size="lg"
                  value={collapsed}
                  options={[
                    { label: "Expanded", value: false },
                    { label: nativeSidebar ? "Hidden" : "Rail", value: true },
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
            <h2 className="text-object">Collection</h2>
            <div className="settings-rows">
              <SettingsRow
                icon={Cloud}
                label="Sync"
                value={
                  info &&
                  (info.orbit
                    ? "Orbit Sync"
                    : [
                        info.server,
                        info.automatic ? "Automatic sync on" : "Automatic sync off",
                      ].join(" · "))
                }
              >
                <Read
                  source={sync.source}
                  fallback={
                    <Skeleton
                      role="status"
                      aria-label="Loading sync settings"
                      className="h-3 w-20"
                    />
                  }
                >
                  {(info) =>
                    info.orbit ? (
                      <Button variant="secondary" onClick={() => setSection("account")}>
                        Manage sync
                      </Button>
                    ) : (
                      <SyncSettingsDialog
                        profile={profile}
                        info={info}
                        disabled={
                          !activity.data ||
                          activity.data.collectionActive ||
                          activity.data.mediaActive
                        }
                        refresh={refresh}
                      />
                    )
                  }
                </Read>
              </SettingsRow>
              <SettingsRow
                icon={Archive}
                tone="mint"
                label="Backups"
                value={
                  policy &&
                  `${policy.daily} daily · ${policy.weekly} weekly · ${policy.monthly} monthly`
                }
              >
                <Read
                  source={backups.source}
                  fallback={
                    <Skeleton
                      role="status"
                      aria-label="Loading backup settings"
                      className="h-3 w-20"
                    />
                  }
                >
                  {(data) => (
                    <BackupSettingsControl
                      profile={profile}
                      settings={data.retention}
                      refresh={refresh}
                      standalone
                    />
                  )}
                </Read>
              </SettingsRow>
            </div>
            <h2 className="mt-6 text-object">Study</h2>
            <div className="settings-rows">
              <SettingsRow
                icon={Clock3}
                tone="indigo"
                label="Study preferences"
                value="Choose when a new day starts and how early to show cards."
              >
                <StudyPreferenceControl profile={profile} refresh={refresh} />
              </SettingsRow>
              <SettingsRow
                icon={Code2}
                tone="slate"
                label="Custom scheduling"
                value="Use the same scheduling script for all decks."
              >
                <CustomSchedulingControl profile={profile} refresh={refresh} />
              </SettingsRow>
              <SettingsRow
                icon={Globe}
                tone="violet"
                label="Card network access"
                value="Choose which websites cards can connect to."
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
