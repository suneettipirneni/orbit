import { Text, View } from "react-native";
import { Button, s } from "./ui";

// The list is still useful after a failed refresh. Keep the same screen,
// selection and search input mounted and put retry next to the stale data.
export function RefreshNotice({ retry }: { retry: () => Promise<void> }) {
  return (
    <View style={[s.panel, s.pad, { gap: 8 }]}>
      <Text accessibilityRole="alert" style={s.sub}>
        Couldn’t refresh. Showing the last available data.
      </Text>
      <Button secondary label="Try again" action={retry} />
    </View>
  );
}
