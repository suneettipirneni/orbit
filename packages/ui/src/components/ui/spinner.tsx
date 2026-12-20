import { cn } from "cn"
import { Loader2Icon } from "lucide-react"

interface SpinnerProps extends React.ComponentProps<"svg"> {}

export function Spinner({ className, ...props }: SpinnerProps) {
  return (
    <Loader2Icon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}
