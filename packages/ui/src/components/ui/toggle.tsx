import { BooleanAction, type BooleanActionProps } from "../value-action"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:bg-muted data-[state=on]:bg-muted [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-raised text-subtle shadow-control hover:bg-muted aria-pressed:border-selection-edge aria-pressed:bg-selected aria-pressed:text-accent-foreground",
      },
      size: {
        default:
          "h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-control has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-(--spacing-control) min-w-(--spacing-control) px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

interface ToggleControlProps
  extends TogglePrimitive.Props, VariantProps<typeof toggleVariants> {}

export function ToggleControl({
  className,
  variant = "default",
  size = "default",
  ...props
}: ToggleControlProps) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export function Toggle(props: BooleanActionProps<ToggleControlProps, "pressed">) {
  if (!props.changeAction) return <ToggleControl {...props} />
  const { changeAction, pressed, ...rest } = props
  return (
    <BooleanAction value={pressed} action={changeAction} busy={rest["aria-busy"]}>
      {(displayed, change, attributes) => (
        <ToggleControl
          {...rest}
          pressed={displayed}
          onPressedChange={change}
          {...attributes}
        />
      )}
    </BooleanAction>
  )
}

export { toggleVariants }
