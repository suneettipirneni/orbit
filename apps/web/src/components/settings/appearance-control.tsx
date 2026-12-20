import { useAsyncRead } from "@orbit/react-hooks";
import { useState } from "react";
import { SunMoon, Sun, Moon, Monitor } from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { readAppearance, saveAppearance, type Appearance } from "../../lib/appearance";
import { SettingsRow } from "./settings-row";

interface AppearanceControlProps {
  /** Use condensed spacing when space is limited. */
  compact?: boolean;
}

export function AppearanceControl({ compact = false }: AppearanceControlProps) {
  const [override, setMode] = useState<Appearance>();
  const [error, setError] = useState("");
  const { data, error: readError } = useAsyncRead(readAppearance, null);
  const mode = override ?? data;
  async function change(next: Appearance, signal: AbortSignal) {
    setError("");
    try {
      const saved = await saveAppearance(next);
      if (!signal.aborted) setMode(saved);
    } catch {
      if (!signal.aborted) setError("Could not save appearance. Try again.");
    }
  }
  const message = error || (readError && "Could not read appearance.");
  const feedback = message && (
    <span role="alert" className="text-destructive">
      {message}
    </span>
  );
  const control = mode && (
    <ViewSwitch<Appearance>
      label="Appearance"
      value={mode}
      className={
        compact ? "w-full [&_button]:flex-1 [&_svg]:hidden" : "@max-[430px]:[&_svg]:hidden"
      }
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
      changeAction={change}
    />
  );
  if (compact)
    return (
      <>
        {feedback}
        {control}
      </>
    );
  return (
    <SettingsRow label="Appearance" icon={SunMoon} tone="slate" value={feedback}>
      {control}
    </SettingsRow>
  );
}
