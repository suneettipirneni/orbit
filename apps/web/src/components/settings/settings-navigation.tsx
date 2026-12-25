import { Archive, PanelsTopLeft, CircleUserRound } from "lucide-react";
import { useSelectionTrack } from "@orbit/ui/hooks/use-selection-track";
import { Button } from "@orbit/ui/button";
export type SettingsSection = "workspace" | "collection" | "account";

interface SettingsNavigationProps {
  /** Section currently being displayed. */
  section: SettingsSection;
  /** Reports the edited value to the owner. */
  onChange: (section: SettingsSection) => void;
}

export function SettingsNavigation({ section, onChange }: SettingsNavigationProps) {
  const track = useSelectionTrack<HTMLElement>(section);
  return (
    <nav ref={track} aria-label="Preferences" className="selection-track settings-tabs">
      {(
        [
          { id: "workspace", label: "Workspace", icon: PanelsTopLeft },
          { id: "account", label: "Account", icon: CircleUserRound },
          { id: "collection", label: "Collection", icon: Archive },
        ] as const
      ).map(({ id, label, icon: Icon }) => (
        <Button
          key={id}
          variant="ghost"
          size="sm"
          className="flex-1 text-muted-foreground aria-[current=page]:bg-transparent aria-[current=page]:text-ink @max-[420px]:gap-0 @max-[420px]:px-1 @max-[420px]:[&_svg]:hidden"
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
