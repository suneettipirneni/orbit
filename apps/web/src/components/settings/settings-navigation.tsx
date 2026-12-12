import { Archive, PanelsTopLeft } from "lucide-react";
import { Button } from "@orbit/ui/button";
export type SettingsSection = "workspace" | "collection";

export function SettingsNavigation({
  section,
  onChange,
}: {
  section: SettingsSection;
  onChange: (section: SettingsSection) => void;
}) {
  return (
    <nav
      aria-label="Preferences"
      className="flex flex-wrap gap-1 @min-[680px]:w-40 @min-[680px]:flex-col"
    >
      {(
        [
          { id: "workspace", label: "Workspace", icon: PanelsTopLeft },
          { id: "collection", label: "Collection", icon: Archive },
        ] as const
      ).map(({ id, label, icon: Icon }) => (
        <Button
          key={id}
          variant="ghost"
          size="sm"
          className="justify-start text-muted-foreground aria-[current=page]:bg-selected aria-[current=page]:text-accent-foreground"
          aria-current={section === id ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden="true" />
          {label}
        </Button>
      ))}
    </nav>
  );
}
