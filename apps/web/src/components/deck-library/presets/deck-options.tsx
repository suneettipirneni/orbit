import { useEffect } from "react";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";

import { Layers2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { request } from "../../../lib/api";
import { useButtonAction, readResult } from "@orbit/react-hooks";
import { AsyncContent } from "../../../lib/async-content";

export function prepareOptions(deckId: number) {
  const controller = new AbortController();
  const source = readResult(
    Promise.all([import("./preset-form"), request("deckPresets", { deckId }, controller.signal)]),
  );
  return { source, cancel: () => controller.abort() };
}

interface Props {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Name identifying this deck options. */
  name: string;
  /** Settings that control this operation. */
  options?: ReturnType<typeof prepareOptions>;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
}
function usePresetDialog(options: Props["options"]) {
  const { pending: busy, run: runAction } = useButtonAction();
  useEffect(() => options?.cancel, [options]);

  return { busy, runAction };
}

export function DeckOptions({ deckId, name, options, close, refresh }: Props) {
  const { busy, runAction } = usePresetDialog(options);
  return (
    <Dialog
      open={!!options}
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
        {options && (
          <AsyncContent
            source={options.source}
            fallback={<SkeletonRows aria-label="Loading deck options" rows={3} />}
          >
            {({ data, error }) => {
              if (!data) return <p role="alert">{error}</p>;
              const [{ PresetForm }, source] = data;
              return (
                <PresetForm
                  deckId={deckId}
                  source={source}
                  busy={busy}
                  runAction={runAction}
                  close={close}
                  saved={() => {
                    close();
                    refresh();
                  }}
                />
              );
            }}
          </AsyncContent>
        )}
      </DialogContent>
    </Dialog>
  );
}
