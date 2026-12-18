import {
  coverGroups,
  coverOptions,
  coverNames,
  shuffleCover,
  type DeckArt,
} from "@orbit/contracts";
import { useState } from "react";
import { Keyboard, Pressable, Text, View, StyleSheet, useWindowDimensions } from "react-native";
import { Cover, CoverIcon } from "./custom-cover";
import { CoverOption } from "./cover-option";
import { color, s } from "./ui";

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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={reset}
          disabled={!resettable || disabled}
          style={[styles.round, !resettable && { opacity: 0.4 }]}
          onPress={() => change(null)}
        >
          <CoverIcon name="reset" size={18} tint={color.text} />
        </Pressable>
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Shuffle cover"
          disabled={disabled}
          style={styles.round}
          onPress={() => change(shuffleCover(art))}
        >
          <CoverIcon name="shuffle" size={18} tint={color.text} />
        </Pressable>
      </View>
      {customize && (
        <View style={[s.row, { justifyContent: "center", marginBottom: 16 }]}>
          <Cover name={title} art={art} width={15} />
          <Text style={[s.heading, { flexShrink: 1 }]} numberOfLines={2}>
            {name.replaceAll("::", " › ")}
          </Text>
        </View>
      )}
      <View style={styles.tabs}>
        {coverGroups.map(({ label }, i) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === i }}
            disabled={disabled}
            onPress={() => {
              Keyboard.dismiss();
              select(i);
            }}
            style={[styles.tab, tab === i && { borderBottomColor: color.text }]}
          >
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{
                fontSize: 14,
                fontWeight: "600",
                color: tab === i ? color.text : color.muted,
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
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
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    minHeight: 216,
    paddingVertical: 10,
  },
  choice: { alignItems: "center", justifyContent: "center", minHeight: 44, gap: 3 },
});
