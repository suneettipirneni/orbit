import { useAsyncRead, useValueAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Check, SunMoon } from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { readAppearance, saveAppearance, type Appearance } from "../../lib/appearance";
import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";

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
  if (compact)
    return (
      <>
        {feedback}
        {mode && (
          <ViewSwitch<Appearance>
            label="Appearance"
            value={mode}
            className="w-full [&_button]:flex-1"
            options={choices}
            changeAction={change}
          />
        )}
      </>
    );
  return (
    <div className="settings-rows">
      <div className="flex items-center gap-3 py-4">
        <span aria-hidden="true" className="preference-icon" data-color="slate">
          <SunMoon className="size-4" />
        </span>
        <h3 className="text-control font-semibold">Appearance</h3>
        {feedback}
      </div>
      {mode && <AppearanceChoices mode={mode} save={change} />}
    </div>
  );
}

const choices = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

interface AppearanceChoicesProps {
  /** Current saved appearance. */
  mode: Appearance;
  /** Persists the selection for all windows. */
  save: (mode: Appearance, signal: AbortSignal) => Promise<void>;
}

function AppearanceChoices({ mode, save }: AppearanceChoicesProps) {
  const { displayed, change, pending } = useValueAction(mode, save);
  return (
    <ToggleGroup
      className="grid w-full grid-cols-3 gap-3 px-1 pt-4 pb-4 @min-[500px]:gap-6"
      aria-label="Appearance"
      aria-busy={pending || undefined}
      value={[displayed]}
    >
      {choices.map(({ value, label }) => (
        <ToggleGroupItem
          key={value}
          value={value}
          onClick={() => change(value)}
          className="h-auto flex-col gap-2.5 p-0 text-control text-subtle hover:bg-transparent aria-pressed:bg-transparent aria-pressed:text-accent-foreground"
        >
          <span className="appearance-sample" data-mode={value} aria-hidden="true">
            {value !== "dark" && <WindowSample dark={false} />}
            {value !== "light" && <WindowSample dark />}
            {displayed === value && (
              <Check
                className="size-4 rounded-full bg-action p-0.5 text-white ring-2 ring-raised"
                strokeWidth={3}
              />
            )}
          </span>
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function WindowSample({ dark }: { dark: boolean }) {
  return (
    <svg viewBox="0 0 180 100" className="size-full" data-dark={dark}>
      <g transform="translate(22 10)">
        <rect width="136" height="80" rx="6" fill={dark ? "#24252b" : "#fff"} />
        <path d="M6 0H35V80H6Q0 80 0 74V6Q0 0 6 0" fill={dark ? "#33353f" : "#edf0f9"} />
        <g fill={dark ? "#e6eaff" : "#445072"}>
          <circle cx="8" cy="8" r="2" fill="#5982f7" />
          <circle cx="14" cy="8" r="2" opacity=".45" />
          <circle cx="20" cy="8" r="2" opacity=".25" />
          <rect x="5" y="18" width="25" height="8" rx="2" fill="#416af4" />
          <path
            d="M9 34h16m-16 9h11m-11 9h15M46 24h75m-75 10h65"
            stroke={dark ? "#e6eaff" : "#445072"}
            strokeWidth="3"
            strokeLinecap="round"
            opacity=".22"
          />
          <rect x="44" y="7" width="29" height="5" rx="2" />
          <rect x="107" y="6" width="20" height="7" rx="3" fill="#416af4" />
        </g>
        {[12, 17, 10, 24, 18, 26, 15, 22, 29].map((height, i) => (
          <rect
            key={i}
            x={44 + i * 9.5}
            y={70 - height}
            width="6"
            height={height}
            rx="2"
            fill={i === 5 ? "#ec72a7" : "#658ffc"}
          />
        ))}
      </g>
    </svg>
  );
}
