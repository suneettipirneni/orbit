import { memo } from "react";
import { Pressable, View, Text, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Cover } from "./artwork";
import { Icon, State, s, color } from "./ui";
import { useDeckRoutes } from "./layout";
import type { CardRow } from "./collection";
export const Row = memo(function Row({
  item,
  selecting,
  status,
  disabled,
  inDeck,
  selected,
  select,
}: {
  selected: boolean;
  selecting?: boolean;
  status?: string;
  disabled?: boolean;
  select?: (id: string) => void;
  item: CardRow;
  inDeck: boolean;
}) {
  const routes = useDeckRoutes();
  const large = useWindowDimensions().fontScale > 1.4;
  const path = item.deck.split(" › ");
  return (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      disabled={disabled}
      accessibilityState={{ selected, disabled, checked: selecting ? selected : undefined }}
      style={({ pressed }) => [
        s.item,
        { paddingHorizontal: select ? 10 : 0, opacity: pressed ? 0.6 : 1 },
        selected && { backgroundColor: color.selected, borderRadius: 16 },
      ]}
      onPress={() =>
        select
          ? select(item.id)
          : router.push({
              pathname: inDeck ? routes.card : "/browse/card",
              params: { id: item.id },
            })
      }
    >
      {selecting && (
        <Icon
          name={selected ? "checkmark.circle.fill" : "circle"}
          tint={selected ? color.blue : color.muted}
        />
      )}
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={s.label} numberOfLines={large ? undefined : 2}>
          {item.title}
        </Text>
        <View style={[s.row, { gap: 9, flexWrap: "wrap" }]}>
          <Cover name={path[0]} width={14} />
          <Text
            style={[s.caption, { flexShrink: 1 }]}
            numberOfLines={large ? undefined : 1}
            ellipsizeMode="head"
          >
            {item.deck}
          </Text>
          {!large && <Text style={s.caption}>·</Text>}
          {status ? <Text style={s.caption}>{status}</Text> : <State queue={item.queue} />}
        </View>
      </View>
      {item.marked && <Icon name="star.fill" tint={color.orange} size={16} />}
      {!select && <Icon name="chevron.right" tint={color.muted} size={14} />}
    </Pressable>
  );
});
