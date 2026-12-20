import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { useState } from "react";
export function useRefreshRevision(event: `orbit:${string}` = "orbit:refresh") {
  const [revision, setRevision] = useState(0);
  useEventListener("window", event, () => setRevision((value) => value + 1));
  return revision;
}
