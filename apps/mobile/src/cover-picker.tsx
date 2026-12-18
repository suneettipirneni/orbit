import { Button, Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import {
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled as disable,
  labelStyle,
  pickerStyle,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import {
  coverGroups,
  coverOptions,
  coverNames,
  shuffleCover,
  type DeckArt,
} from "@orbit/contracts";
import { useState } from "react";
import { Keyboard, Pressable, Text, View, StyleSheet, useWindowDimensions } from "react-native";
import { Cover } from "./custom-cover";
import { CoverOption } from "./cover-option";
import { glassAvailable, s } from "./ui";

function CoverAction({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: "arrow.counterclockwise" | "shuffle";
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Host style={{ width: 56, height: 56 }}>
      <Button
        label={label}
        systemImage={icon}
        onPress={() => {
          Keyboard.dismiss();
          onPress();
        }}
        modifiers={[
          labelStyle("iconOnly"),
          buttonBorderShape("circle"),
          controlSize("large"),
          buttonStyle(glassAvailable ? "glass" : "bordered"),
          disable(disabled),
        ]}
      />
    </Host>
  );
}

export function CoverPicker({
  name,
  art,
  change,
  resettable,
  disabled,
  customize = false,
}: {
  name: string;
  art: DeckArt;
  change: (value: DeckArt | null) => void;
  resettable: boolean;
  disabled: boolean;
  customize?: boolean;
}) {
  const [tab, select] = useState(0);
  const { width, height } = useWindowDimensions();
  const { field, columns } = coverGroups[tab];
  const title = name.split("::").at(-1)?.trim() || "New deck";
  const size = Math.min(
    width * (customize ? 0.35 : 0.32),
    Math.max(72, height * 0.58 - (customize ? 244 : 274)),
    customize ? 148 : 124,
  );
  const reset = name.includes("::") ? "Use parent cover" : "Restore default cover";
  return (
    <>
      <View
        style={[s.row, { justifyContent: "space-evenly", paddingVertical: customize ? 22 : 14 }]}
      >
        <CoverAction
          label={reset}
          icon="arrow.counterclockwise"
          disabled={!resettable || disabled}
          onPress={() => change(null)}
        />
        <View
          accessible
          accessibilityLabel={
            coverNames[art.tone] +
            ", " +
            art.scene +
            ", " +
            art.symbol +
            ", " +
            art.lettering +
            " title"
          }
        >
          <Cover name={title} art={art} width={size} />
        </View>
        <CoverAction
          label="Shuffle cover"
          icon="shuffle"
          disabled={disabled}
          onPress={() => change(shuffleCover(art))}
        />
      </View>
      {customize && (
        <View style={[s.row, { justifyContent: "center", marginBottom: 16 }]}>
          <Cover name={title} art={art} width={15} />
          <Text style={[s.heading, { flexShrink: 1 }]} numberOfLines={2}>
            {name.replaceAll("::", " › ")}
          </Text>
        </View>
      )}
      <Host style={{ width: "100%", height: 44 }}>
        <Picker
          label="Cover features"
          selection={tab}
          onSelectionChange={(index) => {
            Keyboard.dismiss();
            select(index);
          }}
          modifiers={[pickerStyle("segmented"), disable(disabled)]}
        >
          {coverGroups.map(({ label }, index) => (
            <Option key={label} modifiers={[tag(index)]}>
              {label}
            </Option>
          ))}
        </Picker>
      </Host>
      <View
        style={[styles.options, { rowGap: field === "symbol" ? 0 : field === "scene" ? 6 : 12 }]}
      >
        {coverOptions(coverGroups[tab], art).map(
          ({ choice, option, selected: active, name: label }) => {
            return (
              <Pressable
                key={choice}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={label}
                disabled={disabled}
                style={[styles.choice, { width: (100 / columns + "%") as `${number}%` }]}
                onPress={() => {
                  Keyboard.dismiss();
                  change(option);
                }}
              >
                <CoverOption
                  label={label}
                  field={field}
                  art={option}
                  active={active}
                  name={title}
                />
              </Pressable>
            );
          },
        )}
      </View>
    </>
  );
}
const styles = StyleSheet.create({
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    minHeight: 216,
    paddingVertical: 10,
  },
  choice: { alignItems: "center", justifyContent: "center", minHeight: 44, gap: 3 },
});
