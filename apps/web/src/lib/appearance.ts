export type Appearance = "light" | "dark" | "system";
declare global {
  interface Window {
    /** Desktop bridge for appearance. */
    orbitAppearance?: {
      read: () => Promise<Appearance>;
      save: (mode: Appearance) => Promise<Appearance>;
    };
  }
}

const scheme = matchMedia("(prefers-color-scheme: dark)");
const storageKey = "orbit-appearance";
function webPreference(): Appearance {
  try {
    const mode = localStorage.getItem(storageKey);
    if (mode === "light" || mode === "dark" || mode === "system") return mode;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return "light";
}

function apply(mode: Appearance) {
  document.documentElement.dataset.theme =
    mode === "system" ? (scheme.matches ? "dark" : "light") : mode;
}
export function trackAppearance(viewer: boolean) {
  // Electron propagates the effective native theme to each window via matchMedia.
  const native = viewer || !!window.orbitAppearance;
  const refresh = () => apply(native ? "system" : webPreference());
  refresh();
  scheme.addEventListener("change", refresh);
  if (!native) window.addEventListener("storage", refresh);
}

export async function readAppearance() {
  return window.orbitAppearance?.read() ?? webPreference();
}

export async function saveAppearance(mode: Appearance) {
  if (window.orbitAppearance) return window.orbitAppearance.save(mode);
  localStorage.setItem(storageKey, mode);
  apply(mode);
  return mode;
}
