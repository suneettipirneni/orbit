import { useEffect, useEffectEvent } from "react";

export function usePreviewShortcuts(
  move: (direction: number) => void,
  enabled: boolean,
  replay: () => void,
  toggleBackOnly: () => void,
) {
  const navigate = useEffectEvent(move);
  const toggle = useEffectEvent(toggleBackOnly);
  const replayAudio = useEffectEvent(replay);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      if (event.key === "b") {
        event.preventDefault();
        toggle();
      } else if (event.key === "r") {
        event.preventDefault();
        replayAudio();
      } else if (
        enabled &&
        (event.key === "ArrowLeft" ||
          event.key === "ArrowRight" ||
          (event.key === "Enter" &&
            !(event.target instanceof Element && event.target.closest("button,a"))))
      ) {
        event.preventDefault();
        navigate(event.key === "ArrowLeft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [enabled]);
}
