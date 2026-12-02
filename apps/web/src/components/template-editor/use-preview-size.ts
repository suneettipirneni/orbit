import { useEffect, useRef, useState } from "react";

// Preserve the simulated CSS viewport when the editor has less space than the selected device.
export function usePreviewSize(width: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const scale = size.width ? Math.min(1, size.width / width) : 1;
  return {
    viewport,
    style: { width, height: size.height / scale, transform: "scale(" + scale + ")" },
  };
}
