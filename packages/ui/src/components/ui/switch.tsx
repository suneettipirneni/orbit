"use client"

import { BooleanAction } from "../value-action"
import type { ValueAction } from "@orbit/react-hooks"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

function SwitchControl({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] data-checked:bg-action data-unchecked:bg-control-hover data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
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

type ControlProps = Parameters<typeof SwitchControl>[0]
type Props =
  | (ControlProps & { changeAction?: never })
  | (Omit<ControlProps, "onCheckedChange" | "checked" | "defaultChecked"> & {
      checked: boolean
      changeAction: ValueAction<boolean>
    })

function Switch(props: Props) {
  if (!props.changeAction) return <SwitchControl {...props} />
  const { changeAction, checked, ...rest } = props
  return (
    <BooleanAction value={checked} action={changeAction}>
      {(displayed, change, pending) => (
        <SwitchControl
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

export { Switch }
