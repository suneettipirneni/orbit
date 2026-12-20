"use client"

import { BooleanAction, type BooleanActionProps } from "../value-action"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

interface SwitchControlProps extends SwitchPrimitive.Root.Props {
  /** Size variant for the control. */
  size?: "sm" | "default"
}

export function SwitchControl({
  className,
  size = "default",
  ...props
}: SwitchControlProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] data-checked:bg-action data-unchecked:bg-control-hover data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-action-foreground ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0"
      />
    </SwitchPrimitive.Root>
  )
}

export function Switch(props: BooleanActionProps<SwitchControlProps>) {
  if (!props.changeAction) return <SwitchControl {...props} />
  const { changeAction, checked, ...rest } = props
  return (
    <BooleanAction value={checked} action={changeAction} busy={rest["aria-busy"]}>
      {(displayed, change, attributes) => (
        <SwitchControl
          {...rest}
          checked={displayed}
          onCheckedChange={change}
          {...attributes}
        />
      )}
    </BooleanAction>
  )
}
