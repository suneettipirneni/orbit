"use client"

import type * as React from "react"
import { BooleanAction } from "../value-action"
import type { ValueAction } from "@orbit/react-hooks"
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cn } from "cn"
import { CheckIcon, MinusIcon } from "lucide-react"

const checkboxStyle =
  "peer relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-control-hover transition-colors outline-none group-has-disabled/field:opacity-50 group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary"

function CheckboxControl({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxStyle, className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        {props.indeterminate ? <MinusIcon /> : <CheckIcon />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

type ControlProps = Parameters<typeof CheckboxControl>[0]
type Props =
  | (ControlProps & { changeAction?: never })
  | (Omit<ControlProps, "onCheckedChange" | "checked" | "defaultChecked"> & {
      checked: boolean
      changeAction: ValueAction<boolean>
    })

function Checkbox(props: Props) {
  if (!props.changeAction) return <CheckboxControl {...props} />
  const { changeAction, checked, ...rest } = props
  return (
    <BooleanAction value={checked} action={changeAction}>
      {(displayed, change, pending) => (
        <CheckboxControl
          {...rest}
          checked={displayed}
          onCheckedChange={change}
          aria-busy={pending || rest["aria-busy"]}
          data-pending={pending || undefined}
        />
      )}
    </BooleanAction>
  )
}

// Virtual grids own selection, pointer capture and Shift-click. A native
// button provides keyboard activation without a hidden form input and
// a field subscription for every mounted row.
function RowCheckbox({
  checked,
  disabled,
  ...props
}: Omit<React.ComponentProps<"button">, "role" | "type" | "className" | "children"> & { checked: boolean }) {
  return (
    <button
      {...props}
      type="button"
      role="checkbox"
      aria-checked={checked}
      data-slot="checkbox"
      data-checked={checked ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      disabled={disabled}
      className={checkboxStyle}
    >
      {checked && <CheckIcon className="size-3.5" aria-hidden="true" />}
    </button>
  )
}
export { Checkbox, RowCheckbox }
