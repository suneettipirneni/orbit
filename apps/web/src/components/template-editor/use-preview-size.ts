import { useResizeObserver } from "@orbit/ui/hooks/use-resize-observer";
import { useRef, useState } from "react";

// Preserve the simulated CSS viewport when the editor has less space than the selected device.
export function usePreviewSize(width: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useResizeObserver(viewport, (_, { contentRect: rect }) =>
    setSize({ width: rect.width, height: rect.height }),
  );

  const scale = size.width ? Math.min(1, size.width / width) : 1;
  return {
    viewport,
    style: { width, height: size.height / scale, transform: "scale(" + scale + ")" },
  };
}
