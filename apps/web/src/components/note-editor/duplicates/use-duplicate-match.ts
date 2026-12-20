import { useAsyncRead } from "@orbit/react-hooks";
import type { Commands } from "@orbit/contracts";
import { request } from "../../../lib/api";

type Input = Commands["editorDuplicates"]["input"];
function inspect(input: Input, signal: AbortSignal) {
  return request("editorDuplicates", input, signal);
}

export function useDuplicateMatch({ modelId, noteId, firstField, index }: Input) {
  const { data: result, error } = useAsyncRead(
    inspect,
    { modelId, noteId, firstField, index },
    undefined,
    { keepPrevious: true, delayMs: index ? 0 : 220 },
  );
  return { result, error };
}
