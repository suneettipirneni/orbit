import type { ReactNode } from "react";
import { Kbd } from "./ui/kbd";

interface KeyHintProps {
  /** Keys identifying the relevant entries. */
  keys: readonly string[];
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function KeyHint({ keys, children }: KeyHintProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
      {children}
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {keys.map((key) => (
          <Kbd key={key} className="text-subtle">
            {key}
          </Kbd>
        ))}
      </span>
    </span>
  );
}
