import type { ComponentPropsWithRef } from "react";
import { cn } from "cn";

interface ScreenTitleProps extends ComponentPropsWithRef<"h1"> {
  /** Heading level used in the document outline. */
  as?: "h1" | "h2";
}

export function ScreenTitle({ as: Heading = "h1", className, ...props }: ScreenTitleProps) {
  return <Heading {...props} className={cn("text-title", className)} />;
}
