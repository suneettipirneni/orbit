import { coverGroups, coverNames, shuffleCover, type DeckArt } from "@orbit/contracts";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { Cover } from "./artwork";
import { coverColors, symbols } from "./cover-art";
import { color, s } from "./ui";

export function CoverPicker({
  name,
  art,
  change,
  resettable,
  disabled,
}: {
  name: string;
  art: DeckArt;
  change: (value: DeckArt | null) => void;
  resettable: boolean;
  disabled: boolean;
}) {
  const [tab, select] = useState(0);
  const { field, choices } = coverGroups[tab];
  return (
    <View style={{ gap: 16 }} pointerEvents={disabled ? "none" : "auto"}>
      <View
        style={{
          backgroundColor: color.surface,
          borderRadius: 22,
          padding: 16,
          alignItems: "center",
          gap: 10,
        }}
      >
        <Cover name={name} art={art} width={120} />
        <Text style={s.sub}>
          {coverNames[art.tone]} · {art.scene} · {art.symbol} · {art.lettering}
        </Text>
        <View style={[s.row, { gap: 24 }]}>
          <Pressable
            accessibilityRole="button"
            disabled={!resettable}
            hitSlop={10}
            onPress={() => change(null)}
          >
            <Text style={[s.sub, { color: resettable ? color.blue : color.muted }]}>
              {name.includes("::") ? "Use parent cover" : "Restore default"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => change(shuffleCover(art))}
          >
            <Text style={[s.sub, { color: color.blue }]}>Shuffle</Text>
          </Pressable>
        </View>
      </View>
      <View
        style={{
          flexDirection: "row",
          backgroundColor: color.surface,
          padding: 3,
          borderRadius: 12,
        }}
      >
        {coverGroups.map(({ label }, i) => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === i }}
            onPress={() => select(i)}
            style={{
              flex: 1,
              backgroundColor: tab === i ? color.inset : undefined,
              borderRadius: 10,
              alignItems: "center",
              paddingVertical: 9,
            }}
          >
            <Text style={[s.sub, tab === i && { color: color.text, fontWeight: "600" }]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 10 }}>
        {choices.map((choice) => {
          const option = { ...art, [field]: choice };
          const active = choice === art[field];
          const label = field === "tone" ? coverNames[option.tone] : choice;
          return (
            <Pressable
              key={choice}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: active }}
              onPress={() => change(option)}
              style={{
                width: "25%",
                alignItems: "center",
                gap: 5,
                paddingVertical: 8,
                borderRadius: 14,
                backgroundColor: active ? color.selected : undefined,
              }}
            >
              {field === "tone" ? (
                <View
                  style={{
                    height: 38,
                    width: 38,
                    borderRadius: 20,
                    backgroundColor: coverColors(name, option)[0],
                  }}
                />
              ) : field === "symbol" ? (
                <SymbolView
                  name={symbols[option.symbol] ?? "nosign"}
                  size={30}
                  tintColor={active ? color.blue : color.text}
                />
              ) : (
                <Cover name={name} art={option} width={54} />
              )}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  s.sub,
                  {
                    fontSize: 13,
                    textTransform: "capitalize",
                    color: active ? color.blue : color.text,
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
