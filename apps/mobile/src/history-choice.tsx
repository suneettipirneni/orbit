import { Pressable, Text } from "react-native";
import { color, s } from "./ui";

export function Choice({
  title,
  active,
  choose,
}: {
  title: string;
  active: boolean;
  choose: () => void;
}) {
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
      <Text style={[s.caption, { color: active ? color.blue : color.text }]}>{title}</Text>
    </Pressable>
  );
}
