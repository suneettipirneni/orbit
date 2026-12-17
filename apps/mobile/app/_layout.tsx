import { syncClient, mobileAdapter, mobilePause, useAppActive } from "../src/sync";
import { SyncProvider } from "@orbit/sync-client/react";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "react-native";
import { color } from "../src/ui";

// Keep the tabs underneath an editor opened from the Quick Actions widget.
export const unstable_settings = { anchor: "(tabs)" };

export default function Root() {
  const active = useAppActive();
  const theme = useColorScheme() === "dark" ? DarkTheme : DefaultTheme;
  return (
    <SyncProvider client={syncClient} adapter={mobileAdapter} pause={mobilePause} active={active}>
      <ThemeProvider value={theme}>
        <StatusBar style="auto" />
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            contentStyle: { backgroundColor: color.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="review"
            options={{ presentation: "fullScreenModal", title: "Study" }}
          />
          <Stack.Screen
            name="conflicts"
            options={{ presentation: "modal", title: "Compare changes" }}
          />
          <Stack.Screen
            name="attachment-history"
            options={{ presentation: "modal", title: "Saved attachments" }}
          />
          <Stack.Screen
            name="orbit-sync"
            options={{ presentation: "modal", title: "Orbit Sync" }}
          />
          <Stack.Screen name="editor" options={{ presentation: "modal", title: "Add note" }} />
          <Stack.Screen
            name="deck-name"
            options={{
              presentation: "formSheet",
              sheetAllowedDetents: [1],
              sheetGrabberVisible: true,
              title: "New deck",
            }}
          />
        </Stack>
      </ThemeProvider>
    </SyncProvider>
  );
}
