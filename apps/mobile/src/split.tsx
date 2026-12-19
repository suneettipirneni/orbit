import { SafeAreaView } from "react-native-safe-area-context";
import {
  Host,
  NavigationSplitView,
  RNHostView,
  Toolbar,
  useNativeState,
  type NavigationSplitViewVisibility,
} from "@expo/ui/swift-ui";
import {
  containerBackground,
  navigationTitle,
  navigationBarTitleDisplayMode,
  searchable,
} from "@expo/ui/swift-ui/modifiers";
import { Stack } from "expo-router";
import type { SearchBarCommands } from "react-native-screens";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { View } from "react-native";
import { useStudyLayout } from "./layout";
import { color, InSplitView } from "./ui";

// Restore only on a transition out of the split view. Rewriting the text on
// every keystroke would move the insertion point in the native search field.
export function useCompactSearch(split: boolean, query: string) {
  const ref = useRef<SearchBarCommands | null>(null);
  const restore = useEffectEvent(() => {
    if (query) ref.current?.setText(query);
  });
  useEffect(() => {
    if (!split) restore();
  }, [split]);
  return ref;
}

export function DetailPane({ actions, children }: { actions?: ReactNode; children: ReactElement }) {
  return (
    <Toolbar
      modifiers={[
        navigationBarTitleDisplayMode("inline"),
        containerBackground(color.bg, "navigation"),
      ]}
    >
      <RNHostView>
        <View style={{ flex: 1 }}>{children}</View>
      </RNHostView>
      <Toolbar.Content>{actions}</Toolbar.Content>
    </Toolbar>
  );
}

export function StudySplit({
  title,
  prompt,
  query = "",
  onSearch,
  sidebar,
  actions,
  children,
  selected,
  onBack,
}: {
  title: string;
  prompt?: string;
  query?: string;
  onSearch?: (text: string) => void;
  sidebar: ReactElement;
  actions: ReactNode;
  children: ReactElement;
  selected: boolean;
  onBack: () => void;
}) {
  const { wide, width, pad } = useStudyLayout();

  const text = useNativeState(query);

  const [visibility, setVisibility] = useState<NavigationSplitViewVisibility>("all");

  // The iPad split view receives the tab bar's safe area from UIKit.
  // Insetting its host would also stop the sidebar material below the tabs.
  const reserveTabSpace = !pad && wide && width < 930;
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView
        edges={{
          left: "additive",
          right: "additive",
          top: reserveTabSpace ? "maximum" : "off",
        }}
        style={{ flex: 1, paddingTop: reserveTabSpace ? 84 : 0 }}
      >
        <InSplitView value={true}>
          <Host style={{ flex: 1 }} seedColor={color.blue}>
            <NavigationSplitView
              columnVisibility={visibility}
              onColumnVisibilityChange={setVisibility}
              preferredCompactColumn={selected ? "detail" : "sidebar"}
              onPreferredCompactColumnChange={(value) => {
                if (value === "sidebar") onBack();
              }}
            >
              <NavigationSplitView.Sidebar>
                <Toolbar
                  modifiers={[
                    navigationTitle(title),
                    ...(prompt && onSearch
                      ? [
                          searchable(text, {
                            placement: "navigationBarDrawer",
                            prompt,
                            onChange: onSearch,
                          }),
                        ]
                      : []),
                  ]}
                >
                  {sidebar}
                  <Toolbar.Content>{actions}</Toolbar.Content>
                </Toolbar>
              </NavigationSplitView.Sidebar>
              <NavigationSplitView.Detail>{children}</NavigationSplitView.Detail>
            </NavigationSplitView>
          </Host>
        </InSplitView>
      </SafeAreaView>
    </>
  );
}
