import { useButtonAction } from "@orbit/react-hooks";
import { startTransition, useState } from "react";
import type { TextPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

export function useImportFile(open: () => void, error: (message: string) => void) {
  const [preview, setPreview] = useState<TextPreview>();
  const { openDialog } = useButtonAction();
  function chooseFile() {
    void openDialog(async (signal) => {
      try {
        const data = await request("chooseImport", {}, signal);
        if (data && !signal.aborted)
          startTransition(() => {
            setPreview(data);
            open();
          });
      } catch (e) {
        if (!signal.aborted) error((e as Error).message);
      }
    });
  }
  return { preview, chooseFile };
}
