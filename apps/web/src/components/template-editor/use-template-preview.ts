import { useAsyncRead } from "@orbit/react-hooks";
import type { LayoutPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

async function preview(input: LayoutPreview, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, 160);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
  return request("previewLayout", input, signal);
}
export function useTemplatePreview(input: LayoutPreview) {
  const { source, data: face } = useAsyncRead(preview, input, undefined, { keepPrevious: true });
  return { face, source };
}
