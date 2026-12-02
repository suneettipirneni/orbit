import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../../lib/api";

type Input = Commands["editorDuplicates"]["input"];
type Result = Commands["editorDuplicates"]["output"];

export function useDuplicateMatch({ modelId, noteId, firstField, index }: Input) {
  const [response, setResponse] = useState<{ result?: Result; error?: string }>();
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(
      () => {
        request("editorDuplicates", { modelId, noteId, firstField, index }).then(
          (result) => {
            if (current) setResponse({ result });
          },
          (error: Error) => {
            if (current) setResponse({ error: error.message });
          },
        );
      },
      index ? 0 : 220,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [modelId, noteId, firstField, index]);
  return response;
}
