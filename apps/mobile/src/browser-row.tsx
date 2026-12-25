import { DeckMark } from "./deck-mark";

import { Pressable, View, Text, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Icon, State, s, color, cardInset } from "./ui";
import { useDeckRoutes } from "./layout";
import type { CardRow } from "./collection";
interface RowProps {
  /** Whether this item belongs to the current selection. */
  selected: boolean;
  /** Whether batch selection is active. */
  selecting?: boolean;
  /** Current progress or outcome. */
  status?: string;
  /** Prevents interaction while keeping the control visible. */
  disabled?: boolean;
  /** Reports the chosen item to the owner. */
  select?: (id: string) => void;
  /** Entry being rendered. */
  item: CardRow;
  /** Whether to display the row in a deck context. */
  inDeck: boolean;
}

export function Row({ item, selecting, status, disabled, inDeck, selected, select }: RowProps) {
  const routes = useDeckRoutes();
  const large = useWindowDimensions().fontScale > 1.4;
  return (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      disabled={disabled}
      accessibilityState={{ selected, disabled, checked: selecting ? selected : undefined }}
      style={({ pressed }) => [
        s.item,
        { paddingHorizontal: select ? 10 : cardInset, opacity: pressed ? 0.6 : 1 },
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
          tint={selected ? color.accent : color.muted}
        />
      )}
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={s.label} numberOfLines={large ? undefined : 2}>
          {item.title}
        </Text>
        <View style={[s.row, { gap: 9, flexWrap: "wrap" }]}>
          <DeckMark name={item.deck} width={16} />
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
      {!select && <Icon name="chevron.right" tint={color.muted} size={12} />}
    </Pressable>
  );
}
