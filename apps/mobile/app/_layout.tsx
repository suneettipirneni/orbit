import { useLayoutEffect } from "react";

import { syncClient, mobileAdapter, mobilePause, useAppActive } from "../src/sync";
import { SyncProvider } from "@orbit/sync-client/react";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { usePreference } from "../src/preferences";
import { Appearance, Platform, useColorScheme } from "react-native";
import { color } from "../src/ui";

// Keep the tabs underneath an editor opened from the Quick Actions widget.
export const unstable_settings = { anchor: "(tabs)" };

function useAppTheme() {
  const appearance = usePreference("appearance");
  useLayoutEffect(() => Appearance.setColorScheme(appearance), [appearance]);
  const scheme = useColorScheme();
  const dark = (appearance === "auto" ? scheme : appearance) === "dark";
  const theme = dark ? DarkTheme : DefaultTheme;

  return { theme, dark };
}

export function Root() {
  const active = useAppActive();
  const { theme, dark } = useAppTheme();
  const isPhone = Platform.OS === "ios" && !Platform.isPad;
  return (
    <SyncProvider client={syncClient} adapter={mobileAdapter} pause={mobilePause} active={active}>
      <ThemeProvider value={theme}>
        <StatusBar style={dark ? "light" : "dark"} />
        <Stack
          screenOptions={{
            orientation: isPhone ? "portrait_up" : "default",
            headerShadowVisible: false,
            headerTintColor: color.accent,
            statusBarStyle: dark ? "light" : "dark",
            contentStyle: { backgroundColor: color.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="review"
            options={{
              presentation: "fullScreenModal",
              orientation: isPhone ? "all" : "default",
              title: "Study",
            }}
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
              presentation: "modal",
              title: "New deck",
            }}
          />
        </Stack>
      </ThemeProvider>
    </SyncProvider>
  );
}

export default Root;
