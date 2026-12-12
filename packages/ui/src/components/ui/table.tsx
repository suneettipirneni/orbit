import * as React from "react"
import { cn } from "cn"

type TableProps = React.ComponentProps<"table"> & {
  /** Keep the scroll boundary and sticky column labels on the same element. */
  viewport?: React.ComponentProps<"div">
}

function Table({ className, viewport, ...props }: TableProps) {
  return (
    <div
      data-slot="table-container"
      {...viewport}
      className={cn("relative w-full overflow-auto", viewport?.className)}
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-control tabular-nums", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("text-caption [&_th]:text-muted-foreground", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b border-divider has-aria-expanded:bg-muted/50 data-[state=selected]:bg-selected",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-8 px-2.5 text-left align-middle font-medium whitespace-nowrap text-foreground data-[numeric=true]:text-right [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-2.5 py-2 align-middle whitespace-nowrap data-[numeric=true]:text-right [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

/** Visual comparison beside a visible value. Keep the text accessible even when the bar is hidden. */
function TableMeasure({
  value,
  max,
  children,
}: {
  value: number
  max: number
  children: React.ReactNode
}) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  return (
    <span data-slot="table-measure">
      {max > 0 && (
        <span aria-hidden="true">
          <span style={{ width: fraction * 100 + "%" }} />
        </span>
      )}
      <span>{children}</span>
    </span>
  )
}

export {
  Table,
  TableMeasure,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
