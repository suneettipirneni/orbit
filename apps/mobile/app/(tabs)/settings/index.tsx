import { Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { useProfilePause } from "@orbit/sync-client/react";
import Constants from "expo-constants";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { db, report } from "../../../src/collection";
import { managePairing } from "../../../src/pairing";
import { setPreference, usePreference, type Preferences } from "../../../src/preferences";
import { Page, Icon, color, s } from "../../../src/ui";

interface SettingRowProps {
  /** Symbol displayed alongside the label. */
  icon: ComponentProps<typeof Icon>["name"];
  /** Color applied to the foreground. */
  tint: string;
  /** Heading shown to the user. */
  title: string;
}

interface RowProps extends SettingRowProps {
  /** Content rendered inside this component. */
  children: ReactNode;
}
export function Row({ icon, tint, title, children }: RowProps) {
  return (
    <View style={[s.item, { paddingVertical: 11, gap: 12 }]}>
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          backgroundColor: tint,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={17} tint="white" />
      </View>
      <Text style={[s.body, { flex: 1 }]}>{title}</Text>
      {children}
    </View>
  );
}

interface ToggleProps extends SettingRowProps {
  /** Symbol or setting key to look up. */
  name: Exclude<keyof Preferences, "appearance">;
}

export function Toggle({ name, ...row }: ToggleProps) {
  const value = usePreference(name);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={row.title}
      accessibilityState={{ checked: value }}
      onPress={() => setPreference(name, !value)}
    >
      <Row {...row}>
        <Switch pointerEvents="none" accessible={false} value={value} />
      </Row>
    </Pressable>
  );
}

export function Divider() {
  return <View style={[s.line, { marginLeft: 60 }]} />;
}

interface GroupProps {
  /** Heading shown to the user. */
  title: string;
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Note associated with the current card or edit. */
  note?: string;
}

export function Group({ title, children, note }: GroupProps) {
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={[s.label, { marginLeft: 12 }]}>
        {title}
      </Text>
      <View style={s.panel}>{children}</View>
      {note && <Text style={[s.caption, { marginHorizontal: 14, fontWeight: "400" }]}>{note}</Text>}
    </View>
  );
}

export function SyncSettings() {
  const pause = useProfilePause();
  const [busy, setBusy] = useState(false);
  function manage() {
    managePairing((work) => {
      setBusy(true);
      void work()
        .catch(report)
        .finally(() => setBusy(false));
    });
  }
  return (
    <View style={s.panel}>
      <Pressable
        disabled={busy}
        accessibilityRole="button"
        onPress={manage}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <View style={[s.item, { gap: 14 }]}>
          <View
            style={{
              backgroundColor: color.selected,
              width: 50,
              height: 50,
              borderRadius: 25,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="icloud.fill" size={29} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.heading}>Orbit Sync</Text>
            <Text style={s.sub}>
              {busy
                ? "Preparing collection…"
                : db.hasOrbitProfile()
                  ? "Manage collections and devices"
                  : "Set up sync across your devices"}
            </Text>
          </View>
          <Icon name="chevron.right" size={14} tint={color.muted} />
        </View>
      </Pressable>
      {(pause.state === "running" || pause.state === "paused" || pause.state === "saving") && (
        <>
          <Divider />
          <Row icon="arrow.triangle.2.circlepath" tint="#0079e9" title="Sync on this device">
            <Switch
              accessibilityLabel="Sync on this device"
              value={pause.state === "running"}
              disabled={busy || pause.state === "saving"}
              onValueChange={(value) => void pause.setPaused(!value)}
            />
          </Row>
        </>
      )}
      {pause.state === "error" && (
        <Pressable accessibilityRole="button" onPress={pause.retry} style={s.item}>
          <Text style={s.link}>Retry checking sync status</Text>
        </Pressable>
      )}
    </View>
  );
}

export function SettingsScreen() {
  const appearance = usePreference("appearance");
  return (
    <Page compact>
      <SyncSettings />
      <Group title="Appearance">
        <View style={{ padding: 14 }}>
          <Host style={{ width: "100%", height: 36 }}>
            <Picker
              selection={appearance}
              onSelectionChange={(value) => setPreference("appearance", value)}
              modifiers={[pickerStyle("segmented")]}
            >
              <Option modifiers={[tag("auto")]}>System</Option>
              <Option modifiers={[tag("light")]}>Light</Option>
              <Option modifiers={[tag("dark")]}>Dark</Option>
            </Picker>
          </Host>
        </View>
        <View style={[s.line, { marginHorizontal: 14 }]} />
        <Toggle name="gallery" title="Deck gallery" icon="square.grid.2x2.fill" tint="#5856D6" />
        <Divider />
        <Toggle name="recent" title="Show recent cards" icon="clock.fill" tint="#E77027" />
      </Group>
      <Group
        title="Study"
        note="Swipe left for Again, down for Hard, right for Good, or up for Easy. You can always tap a rating."
      >
        <Toggle name="swipe" title="Swipe to rate" icon="hand.draw.fill" tint="#007AFF" />
        <Divider />
        <Toggle name="haptics" title="Study haptics" icon="waveform" tint="#CA417B" />
      </Group>
      <Text style={[s.caption, { alignSelf: "center" }]}>
        Orbit {Constants.nativeAppVersion ?? Constants.expoConfig?.version}
      </Text>
    </Page>
  );
}

export default SettingsScreen;
