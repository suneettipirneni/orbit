import { useEffect, useEffectEvent } from "react";

import { db, type StudyEvents } from "./collection";

// Keep a single native subscription across grades. Each delivery must
// use the committed turn and its current interaction lock.
export function useStudyEvent<K extends keyof StudyEvents>(
  event: K,
  receive: (value: StudyEvents[K]) => void,
) {
  const handle = useEffectEvent(receive);
  useEffect(() => {
    const subscription = db.addListener(event, (value) => handle(value));
    return () => subscription.remove();
  }, [event]);
}
