import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@orbit/ui/components/ui/alert";
import { request } from "../../lib/api";

import type { TypeChange } from "./use-type-library";

export function TypeChangeNotice({
  result,
  close,
  restored,
}: {
  result: TypeChange;
  close: () => void;
  restored: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function undo() {
    if (!result.ticket || busy) return;
    setBusy(true);
    try {
      await request(result.undo, { ticket: result.ticket });
      restored();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Alert role="status">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTitle className="min-w-0 flex-1 break-words">{result.message}</AlertTitle>
        {result.ticket && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void undo()}>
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
