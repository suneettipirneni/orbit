import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction, type RunAction } from "@orbit/react-hooks";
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
import { TagCatalogForm } from "./tag-catalog-form";

const load = (_: unknown, signal?: AbortSignal) => request("tagCatalog", {}, signal);
interface ManageTagsProps {
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function ManageTags({ disabled, refresh }: ManageTagsProps) {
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
interface TagManagerDialogProps {
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Requests a change in visibility. */
  onOpenChange: (open: boolean) => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Name supplied when the view opens. */
  initialName?: string;
  /** Content rendered inside this component. */
  children?: ReactNode;
  /** Restores focus to the originating control. */
  returnFocus?: () => HTMLElement | null;
}

export function TagManagerDialog({
  open,
  onOpenChange,
  refresh,
  initialName,
  children,
  returnFocus,
}: TagManagerDialogProps) {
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
interface TagCatalogLoaderProps {
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Name supplied when the view opens. */
  initialName?: string;
}

export function TagCatalogLoader(props: TagCatalogLoaderProps) {
  const { source } = useAsyncRead(load, null, 0);
  return (
    <Read source={source} fallback={<SkeletonRows aria-label="Loading tags" rows={5} />}>
      {(fields) => <TagCatalogForm initial={fields} {...props} />}
    </Read>
  );
}
