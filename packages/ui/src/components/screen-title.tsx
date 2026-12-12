import type { ComponentPropsWithRef } from "react";
import { cn } from "cn";

export function ScreenTitle({
  as: Heading = "h1",
  className,
  ...props
}: ComponentPropsWithRef<"h1"> & { as?: "h1" | "h2" }) {
  return <Heading {...props} className={cn("text-title", className)} />;
}
