"use client"

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cn } from "cn"

interface TabsProps extends TabsPrimitive.Root.Props {}

export function Tabs({ className, orientation = "horizontal", ...props }: TabsProps) {
  return (
    <TabsPrimitive.Root
      orientation={orientation}
      data-slot="tabs"
      data-orientation={orientation}
      className={cn("group/tabs flex gap-2 data-horizontal:flex-col", className)}
      {...props}
    />
  )
}

interface TabsListProps extends TabsPrimitive.List.Props {}

export function TabsList({ className, children, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "relative isolate inline-flex w-fit items-center justify-center gap-0.5 rounded-lg bg-segment-track p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:flex-col",
        className,
      )}
      {...props}
    >
      <TabsPrimitive.Indicator
        data-slot="tabs-indicator"
        className="pointer-events-none absolute top-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) translate-y-(--active-tab-top) rounded-[6px] bg-segment shadow-segment"
      />
      {children}
    </TabsPrimitive.List>
  )
}

interface TabsTriggerProps extends TabsPrimitive.Tab.Props {}

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-full flex-auto items-center justify-center gap-1.5 rounded-[6px] px-2 py-0.5 text-control font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-active:text-foreground motion-reduce:transition-none",
        "group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}

interface TabsContentProps extends TabsPrimitive.Panel.Props {}

export function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}
