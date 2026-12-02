interface WindowControlsOverlay extends EventTarget {
  readonly visible: boolean;
}

export function trackWindowControls() {
  const { windowControlsOverlay: overlay } = navigator as Navigator & {
    windowControlsOverlay?: WindowControlsOverlay;
  };
  if (!overlay) return;
  const update = () =>
    document.documentElement.toggleAttribute("data-window-controls", overlay.visible);
  update();
  overlay.addEventListener("geometrychange", update);
}
