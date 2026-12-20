declare global {
  interface Window {
    /** Desktop bridge for native sidebar. */
    orbitNativeSidebar?: boolean;
  }
}

export const nativeSidebar = window.orbitNativeSidebar === true;

interface WindowControlsOverlay extends EventTarget {
  /** Whether this surface is visible. */
  readonly visible: boolean;
}

export function trackWindowControls() {
  document.documentElement.toggleAttribute("data-native-sidebar", nativeSidebar);
  const { windowControlsOverlay: overlay } = navigator as Navigator & {
    windowControlsOverlay?: WindowControlsOverlay;
  };
  if (!overlay) return;
  const update = () =>
    document.documentElement.toggleAttribute("data-window-controls", overlay.visible);
  update();
  overlay.addEventListener("geometrychange", update);
}
