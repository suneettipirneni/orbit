import { useEffect, useState } from "react";

interface LocalCloze {
  suggest(id: string, text: string): Promise<{ answer: string } | { error: string }>;
  cancel(id: string): Promise<void>;
}
declare global {
  interface Window {
    orbitCloze?: LocalCloze;
  }
}

export function useClozeSuggestion(text: string) {
  const [result, setResult] = useState<{ answer: string } | { error: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const model = window.orbitCloze;
    if (!model) return;
    const id = crypto.randomUUID();
    let current = true;
    model.suggest(id, text).then(
      (reply) => {
        if (current) setResult(reply);
      },
      () => {
        if (current) setResult({ error: "The local model could not be reached." });
      },
    );
    return () => {
      current = false;
      void model.cancel(id).catch(() => {});
    };
  }, [text, attempt]);
  return {
    result,
    retry() {
      setResult(undefined);
      setAttempt(attempt + 1);
    },
  };
}
