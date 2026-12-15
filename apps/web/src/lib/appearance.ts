export type Appearance = "light" | "dark" | "system";
declare global {
  interface Window {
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
    if (mode === "light" || mode === "system") return mode;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return "dark";
}

function applyNative(mode: Appearance) {
  document.documentElement.dataset.appearance = mode;
  apply(mode);
}
function apply(mode: Appearance) {
  document.documentElement.dataset.theme =
    mode === "system" ? (scheme.matches ? "dark" : "light") : mode;
}
export function trackAppearance(viewer: boolean) {
  // Electron propagates the effective native theme to each window via matchMedia.
  const native = viewer || !!window.orbitAppearance;
  if (window.orbitAppearance) {
    void window.orbitAppearance
      .read()
      .then((mode) => {
        if (!document.documentElement.dataset.appearance) applyNative(mode);
      })
      .catch(() => {
        // Keep following the native theme if preferences are unavailable.
      });
  }
  const refresh = () => {
    if (!native) apply(webPreference());
    else {
      const mode = document.documentElement.dataset.appearance;
      if (!mode || mode === "system") apply("system");
    }
  };
  refresh();
  scheme.addEventListener("change", refresh);
  if (!native) window.addEventListener("storage", refresh);
}

export async function readAppearance() {
  return window.orbitAppearance?.read() ?? webPreference();
}

export async function saveAppearance(mode: Appearance) {
  if (window.orbitAppearance) {
    const saved = await window.orbitAppearance.save(mode);
    applyNative(saved);
    return saved;
  }
  localStorage.setItem(storageKey, mode);
  apply(mode);
  return mode;
}
