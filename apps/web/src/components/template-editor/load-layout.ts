import { request } from "../../lib/api";
export async function loadLayout(modelId: number) {
  const [layout, frame] = await Promise.all([
    request("templateLayout", { modelId }),
    request("templateFrame", {}),
  ]);
  return { layout, frame };
}
