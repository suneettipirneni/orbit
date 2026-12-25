import { Pressable, Text } from "react-native";
import { color, s } from "./ui";

interface ChoiceProps {
  /** Heading shown to the user. */
  title: string;
  /** Whether this view currently owns interaction. */
  active: boolean;
  /** Reports the chosen item to the owner. */
  choose: () => void;
}

export function Choice({ title, active, choose }: ChoiceProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={choose}
      style={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 10,
        backgroundColor: active ? color.selected : color.surface,
        borderRadius: 12,
      }}
    >
      <Text style={[s.caption, { color: active ? color.accent : color.text }]}>{title}</Text>
    </Pressable>
  );
}
