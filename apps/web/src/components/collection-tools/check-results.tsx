import { Files, Copy, Database, FileMinus } from "lucide-react";
import { SelectField } from "@orbit/ui/components/select-field";
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuBadge,
} from "@orbit/ui/components/ui/sidebar";
import type { ReactNode } from "react";
import { tabs, type CheckTab } from "./use-collection-checks";

export function CheckResults({
  tab,
  counts,
  select,
  children,
}: {
  tab: CheckTab;
  counts: (number | undefined)[];
  select: (tab: CheckTab) => void;
  children: ReactNode;
}) {
  const options = tabs.map((value, index) => ({
    value,
    label: counts[index] === undefined ? value : value + " (" + counts[index] + ")",
  }));
  return (
    <div className="grid min-w-0 items-start gap-5 @min-[850px]:grid-cols-[208px_minmax(0,1fr)]">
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
        <SidebarMenu>
          {options.map(({ value }, index) => {
            const Icon = [Files, FileMinus, Copy, Database][index];
            return (
              <SidebarMenuItem key={value}>
                <SidebarMenuButton
                  isActive={tab === value}
                  aria-current={tab === value ? "page" : undefined}
                  aria-controls="collection-check-results"
                  onClick={() => select(value)}
                >
                  <Icon aria-hidden="true" />
                  <span>{value}</span>
                </SidebarMenuButton>
                {counts[index] !== undefined && (
                  <SidebarMenuBadge>{counts[index]}</SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </nav>
      <section
        id="collection-check-results"
        aria-label={tab}
        className="grid min-w-0 content-start gap-3 overflow-hidden rounded-xl border border-border bg-card p-5"
      >
        {children}
      </section>
    </div>
  );
}
