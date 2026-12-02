import { useState } from "react";
import { Layers2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../../card-browser/use-note-fields";
import { PresetForm } from "./preset-form";
const load = (deckId: number) => request("deckPresets", { deckId });
interface Props {
  deckId: number;
  name: string;
  open: boolean;
  close: () => void;
  refresh: () => void;
}
export function DeckOptions({ deckId, name, open, close, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy && !next) close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg">
        <DialogHeader className="min-w-0 gap-1 pr-6">
          <DialogTitle className="text-lg font-semibold tracking-tight">Deck options</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-1.5 text-xs" title={name}>
            <Layers2 className="size-3.5 shrink-0" />
            <span className="truncate">{name}</span>
          </DialogDescription>
        </DialogHeader>
        {open && (
          <LoadOptions
            deckId={deckId}
            busy={busy}
            setBusy={setBusy}
            close={close}
            saved={() => {
              close();
              refresh();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
function LoadOptions({
  deckId,
  ...props
}: {
  deckId: number;
  busy: boolean;
  setBusy: (v: boolean) => void;
  close: () => void;
  saved: () => void;
}) {
  const { fields, error } = useBrowserDetails(load, deckId, 0);
  if (!fields) return <p role={error ? "alert" : "status"}>{error || "Loading deck options…"}</p>;
  return <PresetForm deckId={deckId} source={fields} {...props} />;
}
