import { cn } from "cn"

interface AspectRatioProps extends React.ComponentProps<"div"> {
  /** Proportion used to scale the display. */
  ratio: number
}

export function AspectRatio({ ratio, className, ...props }: AspectRatioProps) {
  return (
    <div
      data-slot="aspect-ratio"
      style={
        {
          "--ratio": ratio,
        } as React.CSSProperties
      }
      className={cn("relative aspect-(--ratio)", className)}
      {...props}
    />
  )
}
