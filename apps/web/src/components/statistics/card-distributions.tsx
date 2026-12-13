import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { useState } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { DistributionChart } from "./distribution-chart";

const loadGraph = (search: string, signal?: AbortSignal) =>
  request("cardDistributions", { search }, signal);

type Browse = (query: string) => void;
function GraphReport({
  search,
  revision,
  browse,
}: {
  search: string;
  revision: number;
  browse: Browse;
}) {
  const { source } = useBrowserDetails(loadGraph, search, revision);
  return (
    <Read
      source={source}
      fallback={
        <Skeleton role="status" aria-label="Loading card distributions" className="h-64 w-full" />
      }
    >
      {(fields) => <DistributionChart data={fields} scope={search} browse={browse} />}
    </Read>
  );
}
export function CardDistributionsDialog({
  search,
  deck,
  browse,
  revision,
}: {
  search?: string;
  deck: string;
  browse: Browse;
  revision: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" title="Card distributions" disabled={search === undefined} />
        }
      >
        <ChartNoAxesColumn /> <span className="@max-[400px]:sr-only">Card distributions</span>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Card distributions</DialogTitle>
          <DialogDescription>{deck} · Current scheduling</DialogDescription>
        </DialogHeader>
        {open && search !== undefined && (
          <GraphReport search={search} revision={revision} browse={browse} />
        )}
      </DialogContent>
    </Dialog>
  );
}
