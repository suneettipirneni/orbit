import { useEffect, useState } from "react";

import { request } from "../../lib/api";

export const loadCardInfo = (cardId: number) => request("cardInfo", { cardId });
export const loadNoteDetails = (noteId: number) => request("noteDetails", { noteId });

export function useBrowserDetails<T, Key>(
  load: (id: Key) => Promise<T>,
  id: Key,
  revision: unknown,
): { fields?: T; error?: string } {
  const [result, setResult] = useState<{ id: Key; fields?: T; error?: string }>();
  useEffect(() => {
    let current = true;
    load(id).then(
      (value) => {
        if (current) {
          setResult({ id, fields: value });
        }
      },
      (e: Error) => {
        if (current) setResult({ id, error: e.message });
      },
    );
    return () => {
      current = false;
    };
  }, [load, id, revision]);
  return result && result.id === id ? result : {};
}
