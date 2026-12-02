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
import { FieldError } from "@orbit/ui/components/ui/field";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../use-note-fields";
import { TagCatalogForm } from "./tag-catalog-form";

const load = () => request("tagCatalog", {});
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
  const [busy, setBusy] = useState(false);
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
            setBusy={setBusy}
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
  setBusy: (v: boolean) => void;
  refresh: () => void;
  initialName?: string;
}) {
  const { fields, error } = useBrowserDetails(load, null, 0);
  if (!fields)
    return error ? (
      <FieldError role="alert">{error}</FieldError>
    ) : (
      <p role="status">Loading tags…</p>
    );
  return <TagCatalogForm initial={fields} {...props} />;
}
