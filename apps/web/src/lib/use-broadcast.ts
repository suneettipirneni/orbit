import { useEffect, useEffectEvent } from "react";

// A detached window can request a snapshot as soon as its listener is
// installed. The owner can also publish a new value on the same channel.
export function useBroadcast(
  name: string | null,
  receive: (message: unknown, channel: BroadcastChannel) => void,
  announce?: unknown,
) {
  const handle = useEffectEvent(receive);
  useEffect(() => {
    if (!name) return;
    const channel = new BroadcastChannel(name);
    channel.onmessage = (event) => handle(event.data, channel);
    if (announce !== undefined) channel.postMessage(announce);
    return () => channel.close();
  }, [name, announce]);
}
