import { useButtonAction } from "@orbit/react-hooks";
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@orbit/ui/components/ui/alert";
import { request } from "../../lib/api";

import type { TypeChange } from "./use-type-library";

interface TypeChangeNoticeProps {
  /** Result returned for the current type change notice. */
  result: TypeChange;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reports that restoration completed. */
  restored: () => void;
}

export function TypeChangeNotice({ result, close, restored }: TypeChangeNoticeProps) {
  const { pending: busy, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  function undo() {
    const { ticket } = result;
    if (!ticket) return;
    return execute(async (signal) => {
      try {
        await request(result.undo, { ticket }, signal);
        restored();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }
  return (
    <Alert role="status">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTitle className="min-w-0 flex-1 break-words">{result.message}</AlertTitle>
        {result.ticket && (
          <Button size="sm" variant="secondary" disabled={busy} action={() => undo()}>
            Undo
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Dismiss notice"
          disabled={busy}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {error && <AlertDescription role="alert">{error}</AlertDescription>}
    </Alert>
  );
}
