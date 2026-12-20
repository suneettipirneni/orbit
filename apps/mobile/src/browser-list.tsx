import { Row } from "./browser-row";
import { useCallback } from "react";
import { FlatList, Text, View } from "react-native";
import { cards, type CardRow, type CardPage } from "./collection";
import { groupRow, cardInset, ScreenFrame, Icon, Skeleton, color, s } from "./ui";

const keyFor = (item: CardRow) => item.id;
export function CardList({
  tools,
  checked,
  toggle,
  selection,
  select,
  page: result,
  scope,
  text,
  more,
  inDeck,
}: {
  tools: React.ReactNode;
  checked?: Set<string>;
  toggle: (id: string) => void;
  selection?: string;
  select?: (id: string) => void;
  page: CardPage;
  scope: number;
  text: string;
  more: () => void;
  inDeck: boolean;
}) {
  const renderRow = useCallback(
    ({ item, index }: { item: CardRow; index: number }) => (
      <View style={!select && groupRow(index, result.rows.length)}>
        {!select && index > 0 && <View style={[s.line, { marginLeft: cardInset }]} />}
        <Row
          item={item}
          inDeck={inDeck}
          selected={checked ? checked.has(item.id) : selection === item.id}
          selecting={!!checked}
          select={checked ? toggle : select}
        />
      </View>
    ),
    [inDeck, selection, select, checked, toggle, result.rows.length],
  );
  return (
    <ScreenFrame transparent>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.page, { gap: 0 }, select && { paddingHorizontal: 10 }]}
        style={[s.screen, select && { backgroundColor: "transparent" }]}
        removeClippedSubviews
        windowSize={7}
        data={result.rows}
        keyExtractor={keyFor}
        onEndReachedThreshold={0.75}
        onEndReached={more}
        ListHeaderComponent={
          <View style={{ gap: 6, paddingBottom: 12, paddingHorizontal: select ? 10 : 0 }}>
            {tools}
            <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={s.heading}>
              {cards(result.total)}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={s.center}>
            <Icon name="rectangle.stack" size={38} tint={color.muted} />
            <Text style={s.heading}>{text || scope ? "No matching cards" : "No cards yet"}</Text>
            <Text style={s.sub}>
              {text || scope ? "Try another search or filter." : "Add a note to get started."}
            </Text>
          </View>
        }
        renderItem={renderRow}
      />
    </ScreenFrame>
  );
}

export function CardListLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading cards"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
    </View>
  );
}
