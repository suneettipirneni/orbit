import { useStudyLayout } from "../../src/layout";
import { NativeTabs } from "expo-router/native-tabs";
import { color } from "../../src/ui";

export default function Tabs() {
  const { pad } = useStudyLayout();

  return (
    <NativeTabs
      sidebarAdaptable={pad}
      preferredPlacement={pad ? "sidebar" : undefined}
      minimizeBehavior={pad ? "never" : "onScrollDown"}
      tintColor={color.blue}
    >
      <NativeTabs.Trigger name="(decks)">
        <NativeTabs.Trigger.Label>{pad ? "Today" : "Decks"}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={pad ? "sun.max" : { default: "rectangle.stack", selected: "rectangle.stack.fill" }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="library" hidden={!pad}>
        <NativeTabs.Trigger.Label>Decks</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "rectangle.stack", selected: "rectangle.stack.fill" }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="statistics">
        <NativeTabs.Trigger.Label>Statistics</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "chart.bar", selected: "chart.bar.fill" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="browse">
        <NativeTabs.Trigger.Label>Browse</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "rectangle.grid.2x2", selected: "rectangle.grid.2x2.fill" }}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
