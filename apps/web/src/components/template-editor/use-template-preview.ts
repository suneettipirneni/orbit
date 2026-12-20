import { useAsyncRead } from "@orbit/react-hooks";
import type { LayoutPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

function preview(input: LayoutPreview, signal: AbortSignal) {
  return request("previewLayout", input, signal);
}
export function useTemplatePreview(input: LayoutPreview) {
  const { source, data: face } = useAsyncRead(preview, input, undefined, {
    keepPrevious: true,
    delayMs: 160,
  });
  return { face, source };
}
