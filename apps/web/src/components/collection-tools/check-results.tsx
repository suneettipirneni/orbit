import { CircleCheck, Files, Copy, Database, FileMinus } from "lucide-react";
import { SelectField } from "@orbit/ui/components/select-field";
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuBadge,
} from "@orbit/ui/components/ui/sidebar";
import type { ReactNode } from "react";
import { tabs, type CheckTab } from "./use-collection-checks";

interface CheckResultsProps {
  /** Currently selected tab. */
  tab: CheckTab;
  /** Totals grouped by category. */
  counts: (number | undefined)[];
  /** Reports the chosen item to the owner. */
  select: (tab: CheckTab) => void;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function CheckResults({ tab, counts, select, children }: CheckResultsProps) {
  const options = tabs.map((value, index) => ({
    value,
    label: counts[index] === undefined ? value : value + " (" + counts[index] + ")",
  }));
  return (
    <div className="grid min-w-0 items-start gap-3 @min-[880px]:grid-cols-[168px_minmax(0,1fr)] @min-[880px]:gap-6">
      <header className="hidden items-center @max-[650px]:flex justify-between gap-2 border-b px-3 py-2">
        <h2>Check</h2>
        <SelectField
          aria-label="Check results"
          items={options}
          value={tab}
          onValueChange={(value) => select(value as CheckTab)}
        />
      </header>
      <nav aria-label="Check results" className="@max-[650px]:hidden">
        <SidebarMenu className="max-w-full flex-row flex-wrap gap-1 @min-[880px]:flex-col">
          {options.map(({ value }, index) => {
            const Icon = [Files, FileMinus, Copy, Database][index];
            return (
              <SidebarMenuItem key={value}>
                <SidebarMenuButton
                  className="pr-8 text-muted-foreground data-active:bg-selected data-active:text-accent-foreground"
                  isActive={tab === value}
                  aria-current={tab === value ? "page" : undefined}
                  aria-controls="collection-check-results"
                  onClick={() => select(value)}
                >
                  <Icon aria-hidden="true" />
                  <span>{value}</span>
                </SidebarMenuButton>
                {counts[index] !== undefined && (
                  <SidebarMenuBadge>
                    {counts[index] === 0 ? (
                      <CircleCheck
                        role="img"
                        aria-label="0 results"
                        className="size-3.5 text-(--phase-review)"
                      />
                    ) : (
                      counts[index]
                    )}
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </nav>
      <section
        role="region"
        id="collection-check-results"
        aria-label={tab}
        className="grid min-w-0 content-start gap-3 pb-4"
      >
        {children}
      </section>
    </div>
  );
}
