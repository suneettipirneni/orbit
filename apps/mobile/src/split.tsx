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

interface DetailPaneProps {
  /** Controls available for this item. */
  actions?: ReactNode;
  /** Content rendered inside this component. */
  children: ReactElement;
}

export function DetailPane({ actions, children }: DetailPaneProps) {
  return (
    <Toolbar modifiers={[navigationBarTitleDisplayMode("inline")]}>
      <RNHostView>
        <View style={{ flex: 1 }}>{children}</View>
      </RNHostView>
      <Toolbar.Content>{actions}</Toolbar.Content>
    </Toolbar>
  );
}

interface StudySplitProps {
  /** Heading shown to the user. */
  title: string;
  /** Text prompting the user for input. */
  prompt?: string;
  /** Search expression used to select matching records. */
  query?: string;
  /** Applies the submitted search expression. */
  onSearch?: (text: string) => void;
  /** Content shown beside the main pane. */
  sidebar: ReactElement;
  /** Controls available for this item. */
  actions: ReactNode;
  /** Content rendered inside this component. */
  children: ReactElement;
  /** Whether this item belongs to the current selection. */
  selected: boolean;
  /** Returns to the preceding view. */
  onBack: () => void;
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
}: StudySplitProps) {
  const { wide, width } = useStudyLayout();

  const text = useNativeState(query);

  const [visibility, setVisibility] = useState<NavigationSplitViewVisibility>("all");

  const reserveTabSpace = wide && width < 930;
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
          <Host style={{ flex: 1 }} seedColor={color.accent}>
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
