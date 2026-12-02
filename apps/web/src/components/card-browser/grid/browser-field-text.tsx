import type { BrowserTextAppearance } from "@orbit/contracts";

export function BrowserFieldText({
  value,
  appearance,
  title,
}: {
  value: string;
  appearance?: BrowserTextAppearance;
  title?: boolean;
}) {
  return (
    <span
      className={title ? "browser-row-title" : undefined}
      data-browser-font-size={appearance?.fontSize}
      style={{
        fontFamily: appearance?.fontFamily
          ? CSS.escape(appearance.fontFamily) + ", var(--font-sans)"
          : undefined,
        fontSize: appearance?.fontSize,
        lineHeight: appearance?.fontSize ? 1.4 : undefined,
      }}
    >
      {value}
    </span>
  );
}
