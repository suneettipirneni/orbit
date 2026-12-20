import { cn } from "cn"

interface SkeletonProps extends React.ComponentProps<"span"> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <span
      data-slot="skeleton"
      className={cn(
        "block animate-pulse rounded-md bg-muted motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  )
}

interface SkeletonRowsProps extends React.ComponentProps<"span"> {
  /** Rows in display order. */
  rows: number
}

export function SkeletonRows({ rows, className, ...props }: SkeletonRowsProps) {
  return (
    <span
      role="status"
      className={cn("grid w-full min-w-0 content-start gap-3 px-3 py-4", className)}
      {...props}
    >
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton
          key={index}
          className={cn("h-3.5", ["w-2/3", "w-5/6", "w-1/2"][index % 3])}
        />
      ))}
    </span>
  )
}
