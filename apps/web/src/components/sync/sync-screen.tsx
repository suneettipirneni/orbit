import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Badge } from "@orbit/ui/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardAction,
} from "@orbit/ui/components/ui/card";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { WorkspacePath } from "../workspace/workspace-path";
import { useState } from "react";
import { Cloud, RefreshCw } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { useSyncActivity } from "./use-sync-activity";
import { ServerStatus } from "./server-status";
import { SyncHistory } from "./sync-history";
import { SyncSettingsDialog } from "./sync-settings-dialog";
import { SignInDialog } from "./sign-in-dialog";
import { OrbitStatus } from "./orbit-status";

const loadOverview = (_: unknown, signal?: AbortSignal) => request("syncOverview", {}, signal);
interface SyncScreenProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Version used to detect changes to the sync screen. */
  revision: number;
}

export function SyncScreen({ profile, revision }: SyncScreenProps) {
  const [edits, setEdits] = useState(0);
  const { source, data: info, error } = useAsyncRead(loadOverview, profile, revision + ":" + edits);
  const activity = useSyncActivity();
  const [failure, setFailure] = useState("");
  const active = activity.data?.collectionActive || activity.data?.mediaActive;
  function sync(signal: AbortSignal) {
    setFailure("");
    return request("native", { action: "sync" }, signal).catch((e: Error) => setFailure(e.message));
  }
  const refresh = () => setEdits((value) => value + 1);
  return (
    <div className="content sync-page @container">
      <WorkspacePath title="Sync">
        {info?.signedIn && (
          <Button disabled={!activity.data || active} action={sync}>
            <RefreshCw />
            {active ? "Syncing…" : "Sync now"}
          </Button>
        )}
      </WorkspacePath>
      {(failure || error || activity.error) && (
        <Alert variant="destructive">
          <AlertDescription>{failure || error || activity.error}</AlertDescription>
        </Alert>
      )}
      <Read
        source={source}
        fallback={<SkeletonRows aria-label="Loading sync settings" rows={3} />}
        failure={() => null}
      >
        {(info) =>
          info.orbit ? (
            <OrbitStatus state={activity.data?.orbit ?? info.orbit} />
          ) : (
            <>
              <header className="mt-7 mb-5 max-w-5xl">
                <ScreenTitle>Collection sync</ScreenTitle>
                <p className="mt-1 text-control text-muted-foreground">
                  {info.signedIn
                    ? "Keep your study progress together across devices."
                    : "This collection is local. You can study and edit without an account or sync server."}
                </p>
              </header>
              <Card className="mb-6 max-w-5xl gap-0 py-0">
                <div
                  className="flex flex-col gap-5 py-6 @min-[650px]:flex-row @min-[650px]:items-center @min-[650px]:justify-between"
                  aria-label="Sync account"
                >
                  <CardHeader className="flex-1">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-primary/15 bg-selected/40">
                        <Cloud className="size-5 text-primary" />
                      </div>
                      <div className="flex min-w-0 flex-col gap-1">
                        <h2 className="text-sm font-semibold break-all">
                          {info.signedIn ? info.account || "Signed in" : "Connect your collection"}
                        </h2>
                        <p className="text-xs leading-5 text-muted-foreground">
                          {info.signedIn
                            ? info.server
                            : `Sign in to ${info.server} to sync notes, reviews, and media across devices.`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Last collection sync:{" "}
                          {info.lastSync ? new Date(info.lastSync).toLocaleString() : "Never"}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="shrink-0">
                    {info.signedIn ? (
                      <SyncSettingsDialog
                        profile={profile}
                        info={info}
                        disabled={!!active}
                        refresh={refresh}
                        signOut
                      />
                    ) : (
                      <SignInDialog
                        info={info}
                        profile={profile}
                        disabled={!activity.data || !!active}
                        refresh={refresh}
                      />
                    )}
                  </CardContent>
                </div>
                <dl
                  className="grid grid-cols-3 divide-x divide-border border-t border-border bg-muted/50 py-4"
                  aria-label="Local collection"
                >
                  {(["cards", "notes", "decks"] as const).map((key) => (
                    <div
                      key={key}
                      className="flex flex-wrap items-baseline justify-between gap-2 px-5"
                    >
                      <dt className="text-control capitalize text-muted-foreground">{key}</dt>
                      <dd className="text-lg font-semibold tracking-tight tabular-nums">
                        {info[key].toLocaleString()}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <div className="grid min-w-0 max-w-5xl items-start gap-5 @min-[850px]:grid-cols-[minmax(0,1fr)_320px]">
                <div className="grid min-w-0 gap-4 @min-[850px]:col-start-2 @min-[850px]:row-start-1">
                  {info.signedIn && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>Server status</CardTitle>
                        <CardDescription>
                          Compare this collection with {info.server}.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        {info.signedIn && (
                          <ServerStatus
                            key={[
                              info.lastSync,
                              edits,
                              info.server,
                              activity.data?.events.find((e) => e.source === "Collection")?.at,
                            ].join("-")}
                            disabled={!!active}
                          />
                        )}
                      </CardContent>
                    </Card>
                  )}
                  <Card size="sm">
                    <CardHeader className="border-b">
                      <CardTitle>Sync settings</CardTitle>
                      <CardAction>
                        <SyncSettingsDialog
                          profile={profile}
                          info={info}
                          disabled={!!active}
                          refresh={refresh}
                        />
                      </CardAction>
                    </CardHeader>
                    <CardContent>
                      <dl className="grid gap-3 text-xs [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-3 [&_dt]:text-muted-foreground">
                        <div>
                          <dt>On profile open and close</dt>
                          <dd>
                            <Badge variant="secondary">{info.automatic ? "On" : "Off"}</Badge>
                          </dd>
                        </div>
                        <div>
                          <dt>Sync media</dt>
                          <dd>
                            <Badge variant="secondary">{info.mediaEnabled ? "On" : "Off"}</Badge>
                          </dd>
                        </div>
                        <div>
                          <dt>Periodic media sync</dt>
                          <dd>
                            {info.mediaEnabled && info.periodicMinutes > 0
                              ? info.periodicMinutes + " min"
                              : "Off"}
                          </dd>
                        </div>
                      </dl>
                    </CardContent>
                  </Card>
                </div>
                <div className="min-w-0 @min-[850px]:col-start-1 @min-[850px]:row-start-1">
                  <SyncHistory activity={activity} />
                </div>
              </div>
            </>
          )
        }
      </Read>
    </div>
  );
}
