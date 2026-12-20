import { browserItem, browserCount, type BrowserRows } from "./browser-rows";
import { Row } from "./browser-row";

import { VirtualizedList, Text, View } from "react-native";
import { cards, type CardRow } from "./collection";
import { groupRow, cardInset, ScreenFrame, Icon, Skeleton, color, s } from "./ui";

const keyFor = (item: CardRow) => item.id;
interface CardListProps {
  /** Additional controls for this view. */
  tools: React.ReactNode;
  /** Items checked for the next action. */
  checked?: Set<string>;
  /** Switches the current selection or visibility. */
  toggle: (id: string) => void;
  /** Items included in the current selection. */
  selection?: string;
  /** Reports the chosen item to the owner. */
  select?: (id: string) => void;
  /** Visible cards loaded so far. */
  page: BrowserRows;
  /** Restricts which records the operation can affect. */
  scope: number;
  /** Text displayed for this entry. */
  text: string;
  /** Requests the next page of cards. */
  more: () => void;
  /** Whether to display the row in a deck context. */
  inDeck: boolean;
}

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
}: CardListProps) {
  const renderRow = ({ item, index }: { item: CardRow; index: number }) => (
    <View style={!select && groupRow(index, result.length)}>
      {!select && index > 0 && <View style={[s.line, { marginLeft: cardInset }]} />}
      <Row
        item={item}
        inDeck={inDeck}
        selected={checked ? checked.has(item.id) : selection === item.id}
        selecting={!!checked}
        select={checked ? toggle : select}
      />
    </View>
  );
  return (
    <ScreenFrame transparent>
      <VirtualizedList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.page, { gap: 0 }, select && { paddingHorizontal: 10 }]}
        style={[s.screen, select && { backgroundColor: "transparent" }]}
        removeClippedSubviews
        windowSize={7}
        data={result}
        getItem={browserItem}
        getItemCount={browserCount}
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
