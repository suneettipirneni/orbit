import { useAsyncRead } from "@orbit/react-hooks";
import { useMemo, useState } from "react";

interface LocalCloze {
  suggest(id: string, text: string): Promise<{ answer: string } | { error: string }>;
  cancel(id: string): Promise<void>;
}
declare global {
  interface Window {
    orbitCloze?: LocalCloze;
  }
}

async function suggest({ text }: { text: string }, signal: AbortSignal) {
  const model = window.orbitCloze;
  if (model) {
    const id = crypto.randomUUID();
    signal.addEventListener(
      "abort",
      () => {
        void model.cancel(id).catch(() => {});
      },
      { once: true },
    );
    try {
      return await model.suggest(id, text);
    } catch {}
  }
  return { error: "The local model could not be reached." };
}
export function useClozeSuggestion(text: string) {
  const [attempt, retry] = useState(0);
  const key = useMemo(() => ({ text, attempt }), [text, attempt]);
  const { source, data } = useAsyncRead(suggest, key);
  return { source, result: data, retry: () => retry((v) => v + 1) };
}
