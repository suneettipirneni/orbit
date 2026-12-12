import { useEffect, useState } from "react";
import { SunMoon, Sun, Moon, Monitor } from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { readAppearance, saveAppearance, type Appearance } from "../../lib/appearance";
import { SettingsRow } from "./settings-row";

export function AppearanceControl() {
  const [mode, setMode] = useState<Appearance>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void readAppearance().then(setMode, () => setError("Could not read appearance."));
  }, []);
  async function change(next: Appearance) {
    if (saving || mode === next) return;
    setSaving(true);
    setError("");
    try {
      setMode(await saveAppearance(next));
    } catch {
      setError("Could not save appearance. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <SettingsRow
      label="Appearance"
      icon={SunMoon}
      tone="slate"
      value={
        error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : undefined
      }
    >
      {mode && (
        <ViewSwitch<Appearance>
          label="Appearance"
          value={mode}
          className="@max-[430px]:[&_svg]:hidden"
          options={[
            {
              label: (
                <>
                  <Sun />
                  Light
                </>
              ),
              value: "light",
            },
            {
              label: (
                <>
                  <Moon />
                  Dark
                </>
              ),
              value: "dark",
            },
            {
              label: (
                <>
                  <Monitor />
                  System
                </>
              ),
              value: "system",
            },
          ]}
          onChange={change}
        />
      )}
    </SettingsRow>
  );
}
