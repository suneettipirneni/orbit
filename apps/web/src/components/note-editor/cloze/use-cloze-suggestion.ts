import { useAsyncRead } from "@orbit/react-hooks";
import { useState } from "react";

interface LocalCloze {
  /** Resolves with a suggested cloze answer. */
  suggest(id: string, text: string): Promise<{ answer: string } | { error: string }>;
  /** Cancels the pending suggestion. */
  cancel(id: string): Promise<void>;
}
declare global {
  interface Window {
    /** Desktop bridge for cloze. */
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
  const key = { text, attempt };
  const { source, data } = useAsyncRead(suggest, key);
  return { source, result: data, retry: () => retry((v) => v + 1) };
}
