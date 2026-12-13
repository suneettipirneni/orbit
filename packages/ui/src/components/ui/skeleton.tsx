import { cn } from "cn"

function Skeleton({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="skeleton"
      className={cn("block animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
      {...props}
    />
  )
}

function SkeletonRows({rows, className, ...props}: React.ComponentProps<"span"> & { rows: number }) {
  return (
    <span role="status" className={cn("grid w-full min-w-0 content-start gap-3 px-3 py-4", className)} {...props}>
      {Array.from({length: rows}, (_, index) => (
        <Skeleton key={index} className={cn("h-3.5", ["w-2/3","w-5/6","w-1/2"][index % 3])} />
      ))}
    </span>
  )
}

export { Skeleton, SkeletonRows }
