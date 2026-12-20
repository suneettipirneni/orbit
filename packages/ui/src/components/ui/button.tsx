import { useButtonAction, type ButtonAction } from "@orbit/react-hooks"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,translate] outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 duration-100 motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-action bg-linear-to-b from-white/4 to-transparent shadow-action active:shadow-none text-action-foreground hover:bg-primary-hover active:brightness-90",
        outline:
          "border-input/80 bg-raised text-ink shadow-control hover:border-control-hover hover:bg-muted active:shadow-none hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "border-input bg-secondary shadow-control text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "text-subtle hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-(--spacing-control) gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-(--spacing-control-sm) gap-1.5 rounded-[min(var(--radius-md),12px)] px-2.5 text-control in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-2 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-(--spacing-control)",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

interface ButtonProps extends ButtonPrimitive.Props, VariantProps<typeof buttonVariants> {
  /** Performs the operation when the control is activated. */
  action?: ButtonAction
}

export function Button({
  action,
  onClick,
  disabled,
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonProps) {
  const { pending, activate } = useButtonAction()
  const click: NonNullable<ButtonProps["onClick"]> = (event) => {
    const invoke = action
      ? (signal: AbortSignal) => {
          if (!event.defaultPrevented) return action(signal)
        }
      : undefined
    if (disabled || !activate(() => onClick?.(event), invoke)) event.preventDefault()
  }

  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant ?? "default"}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      disabled={disabled || pending}
      aria-busy={pending || props["aria-busy"]}
      data-pending={pending || undefined}
      onClick={action || onClick ? click : undefined}
    />
  )
}

// Grid activation belongs to the cell. Rows need native button semantics
// and the same appearance, without an async action owner per result.
const gridTitleStyle = cn(
  buttonVariants({
    variant: "ghost",
    size: "xs",
    className:
      "w-full justify-start px-0 text-left hover:bg-transparent @max-[645px]:h-auto @max-[645px]:min-h-6 @max-[645px]:py-1",
  }),
)

interface GridTitleButtonProps extends Omit<
  React.ComponentProps<"button">,
  "type" | "className"
> {}

export function GridTitleButton(props: GridTitleButtonProps) {
  return (
    <button
      {...props}
      type="button"
      data-slot="button"
      data-variant="ghost"
      className={gridTitleStyle}
    />
  )
}

export { buttonVariants }
