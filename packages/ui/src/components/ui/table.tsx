import * as React from "react"
import { cn } from "cn"

interface TableProps extends React.ComponentProps<"table"> {
  /** Keep the scroll boundary and sticky column labels on the same element. */
  viewport?: React.ComponentProps<"div">
}

export function Table({ className, viewport, ...props }: TableProps) {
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

interface TableHeaderProps extends React.ComponentProps<"thead"> {}

export function TableHeader({ className, ...props }: TableHeaderProps) {
  return (
    <thead
      data-slot="table-header"
      className={cn("text-caption [&_th]:text-muted-foreground", className)}
      {...props}
    />
  )
}

interface TableBodyProps extends React.ComponentProps<"tbody"> {}

export function TableBody({ className, ...props }: TableBodyProps) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

interface TableFooterProps extends React.ComponentProps<"tfoot"> {}

export function TableFooter({ className, ...props }: TableFooterProps) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  )
}

interface TableRowProps extends React.ComponentProps<"tr"> {}

export function TableRow({ className, ...props }: TableRowProps) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b border-divider has-aria-expanded:bg-muted/50 data-[state=selected]:bg-selected",
        className,
      )}
      {...props}
    />
  )
}

interface TableHeadProps extends React.ComponentProps<"th"> {}

export function TableHead({ className, ...props }: TableHeadProps) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-8 px-2.5 text-left align-middle font-medium whitespace-nowrap text-foreground data-[numeric=true]:text-right [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  )
}

interface TableCellProps extends React.ComponentProps<"td"> {}

export function TableCell({ className, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-2.5 py-2 align-middle whitespace-nowrap data-[numeric=true]:text-right [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  )
}

interface TableCaptionProps extends React.ComponentProps<"caption"> {}

export function TableCaption({ className, ...props }: TableCaptionProps) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

interface TableMeasureProps {
  /** Current value presented by the control. */
  value: number
  /** Maximum accepted value. */
  max: number
  /** Content rendered inside this component. */
  children: React.ReactNode
}

/** Visual comparison beside a visible value. Keep the text accessible even when the bar is hidden. */
export function TableMeasure({ value, max, children }: TableMeasureProps) {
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
