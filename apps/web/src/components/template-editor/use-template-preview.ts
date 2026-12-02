import { useEffect, useState } from "react";
import type { LayoutFace, LayoutPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

export function useTemplatePreview(input: LayoutPreview) {
  const [result, setResult] = useState<{ face?: LayoutFace; error?: string }>({});
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      request("previewLayout", input).then(
        (face) => {
          if (active) setResult({ face });
        },
        (e: Error) => {
          if (active) setResult({ error: e.message });
        },
      );
    }, 160);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [input]);
  return result;
}
