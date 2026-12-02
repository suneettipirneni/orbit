import { useRef, useState } from "react";
import type { TextPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

export function useImportFile(open: () => void, error: (message: string) => void) {
  const [preview, setPreview] = useState<TextPreview>();
  const choosing = useRef(false);
  async function chooseFile() {
    if (choosing.current) return;
    choosing.current = true;
    try {
      const data = await request("chooseImport", {});
      if (data) {
        setPreview(data);
        open();
      }
    } catch (e) {
      error((e as Error).message);
    } finally {
      choosing.current = false;
    }
  }
  return { preview, chooseFile };
}
