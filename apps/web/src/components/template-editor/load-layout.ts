import { request } from "../../lib/api";
export async function loadLayout(modelId: number, signal?: AbortSignal) {
  const [layout, frame] = await Promise.all([
    request("templateLayout", { modelId }, signal),
    request("templateFrame", {}, signal),
  ]);
  return { layout, frame };
}
