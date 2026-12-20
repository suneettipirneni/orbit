import type { BrowserTextAppearance } from "@orbit/contracts";

interface BrowserFieldTextProps {
  /** Current value presented by the control. */
  value: string;
  /** Text formatting applied to the browser row. */
  appearance?: BrowserTextAppearance;
  /** Heading shown to the user. */
  title?: boolean;
}

export function BrowserFieldText({ value, appearance, title }: BrowserFieldTextProps) {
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
