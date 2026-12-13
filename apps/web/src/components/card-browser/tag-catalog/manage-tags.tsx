import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useButtonAction, type RunAction } from "@orbit/react-hooks";
import { Read } from "../../../lib/async-content";
import { searchOptionsTrigger } from "../search-options";
import { useState, type ReactNode } from "react";
import { Tags } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../use-note-fields";
import { TagCatalogForm } from "./tag-catalog-form";

const load = (_: unknown, signal?: AbortSignal) => request("tagCatalog", {}, signal);
export function ManageTags({ disabled, refresh }: { disabled: boolean; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <TagManagerDialog
      open={open}
      onOpenChange={setOpen}
      refresh={refresh}
      returnFocus={searchOptionsTrigger}
    >
      <DialogTrigger
        render={<Button variant="ghost" size="sm" />}
        id="manage-tags"
        data-workspace-command=""
        disabled={disabled}
        aria-label="Manage tags"
        title="Manage tags"
      >
        <Tags />
        <span>Tags</span>
      </DialogTrigger>
    </TagManagerDialog>
  );
}
export function TagManagerDialog({
  open,
  onOpenChange,
  refresh,
  initialName,
  children,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  refresh: () => void;
  initialName?: string;
  children?: ReactNode;
  returnFocus?: () => HTMLElement | null;
}) {
  const { pending: busy, run: runAction } = useButtonAction();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      {children}
      <DialogContent
        finalFocus={returnFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Manage tags</DialogTitle>
          <DialogDescription>Changes apply across this collection.</DialogDescription>
        </DialogHeader>
        {open && (
          <TagCatalogLoader
            busy={busy}
            runAction={runAction}
            refresh={refresh}
            initialName={initialName}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
function TagCatalogLoader(props: {
  busy: boolean;
  runAction: RunAction;
  refresh: () => void;
  initialName?: string;
}) {
  const { source } = useBrowserDetails(load, null, 0);
  return (
    <Read source={source} fallback={<SkeletonRows aria-label="Loading tags" rows={5} />}>
      {(fields) => <TagCatalogForm initial={fields} {...props} />}
    </Read>
  );
}
