import { Text, View } from "react-native";
import { Button, color, s } from "./ui";

// Show the other version alongside the existing input. Never run a note's
// HTML in the comparison, even when that same text normally renders a card.
// Choosing a value edits the form only. Save checks the displayed revision
// again in case another change arrived while the user was deciding.
interface DraftComparisonProps {
  /** Human-readable text identifying this control. */
  label: string;
  /** Saved searches available in the current profile. */
  saved: string;
  /** Reports the chosen item to the owner. */
  choose: (useSaved: boolean) => void;
}

export function DraftComparison({ label, saved, choose }: DraftComparisonProps) {
  return (
    <View style={{ gap: 8, padding: 12, backgroundColor: color.selected, borderRadius: 12 }}>
      <Text accessibilityRole="header" style={s.label}>
        Saved version of {label}
      </Text>
      <Text selectable style={s.body}>
        {saved || "Empty"}
      </Text>
      <Button secondary label="Keep my edit" press={() => choose(false)} />
      <Button secondary label="Use saved version" press={() => choose(true)} />
    </View>
  );
}
