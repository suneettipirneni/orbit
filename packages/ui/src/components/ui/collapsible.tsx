import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"

interface CollapsibleProps extends CollapsiblePrimitive.Root.Props {}

export function Collapsible({ ...props }: CollapsibleProps) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />
}

interface CollapsibleTriggerProps extends CollapsiblePrimitive.Trigger.Props {}

export function CollapsibleTrigger({ ...props }: CollapsibleTriggerProps) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
}

interface CollapsibleContentProps extends CollapsiblePrimitive.Panel.Props {}

export function CollapsibleContent({ ...props }: CollapsibleContentProps) {
  return <CollapsiblePrimitive.Panel data-slot="collapsible-content" {...props} />
}
