import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Badge } from "@orbit/ui/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardAction,
} from "@orbit/ui/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@orbit/ui/components/ui/empty";
import { History } from "lucide-react";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import type { useSyncActivity } from "./use-sync-activity";
import { MediaLogDialog } from "./media-log-dialog";

interface SyncHistoryProps {
  /** Activity snapshot for the current session. */
  activity: ReturnType<typeof useSyncActivity>;
}

export function SyncHistory({ activity }: SyncHistoryProps) {
  return (
    <Card size="sm" className="min-w-0 gap-0 ">
      <CardHeader className="border-b">
        <CardTitle>Session activity</CardTitle>
        <CardDescription>Collection and media transfers in this session.</CardDescription>
        <CardAction>
          <MediaLogDialog activity={activity.data} />
        </CardAction>
      </CardHeader>
      <CardContent className="px-0">
        <Read
          source={activity.source}
          fallback={<SkeletonRows aria-label="Loading activity" rows={5} />}
          failure={() => null}
        >
          {(activity) =>
            activity.events.length ? (
              <Table viewport={{ className: "max-h-96" }} aria-label="Sync session activity">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Time</TableHead>
                    <TableHead scope="col">Source</TableHead>
                    <TableHead scope="col">Activity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activity.events.map((event, i) => (
                    <TableRow key={activity.events.length - i + ":" + event.at}>
                      <TableCell className="align-top text-muted-foreground">
                        <time dateTime={new Date(event.at).toISOString()}>
                          {new Date(event.at).toLocaleTimeString()}
                        </time>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant="secondary">{event.source}</Badge>
                      </TableCell>
                      <TableCell className="wrap-anywhere whitespace-normal">
                        {event.message}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty className="min-h-56">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <History />
                  </EmptyMedia>
                  <EmptyTitle>No sync activity in this session.</EmptyTitle>
                </EmptyHeader>
              </Empty>
            )
          }
        </Read>
      </CardContent>
    </Card>
  );
}
