import { useFilterValues } from "@orbit/study-sync/react";
import { useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useAsyncRead } from "@orbit/react-hooks";
import { escapeFilterValue } from "@orbit/contracts/search";
import { cards, study, cardBrowser, type Detail } from "./collection";
import { Button, color, Icon, s, Skeleton } from "./ui";
import { SavedCard } from "./card-detail";

type Kind = "note" | "card";
const kinds = { note: "Note types", card: "Card templates" };

async function example([query, deck]: readonly [string, string | undefined], signal: AbortSignal) {
  const page = await cardBrowser.preview(query, deck ?? null, 1);
  if (signal.aborted || !page.rows.length) return { total: 0 };
  const detail: Detail = await study.detail(page.rows[0].id);
  return { total: page.total, detail };
}

interface TypeExamplesProps {
  /** Deck name or path in the collection. */
  deck?: string;
  /** Dismisses the current surface. */
  close: () => void;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
}

export function TypeExamples({ deck, close, browse }: TypeExamplesProps) {
  const [kind, choose] = useState<Kind>("note");
  const [selected, select] = useState("");
  const catalog = useFilterValues(kind, (field) => cardBrowser.filterValues(field));
  const query = kind + ':"' + escapeFilterValue(selected) + '"';
  const key = [query, deck] as const;
  const preview = useAsyncRead(example, key, undefined, { enabled: !!selected });
  const back = () => (selected ? select("") : close());
  return (
    <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={back}>
      <View style={[s.screen, { padding: 20, gap: 16 }]}>
        <View style={s.between}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={selected ? "Back" : "Close"}
            style={{ padding: 10 }}
            onPress={back}
          >
            <Icon name={selected ? "chevron.left" : "xmark"} />
          </Pressable>
          <Text accessibilityRole="header" style={[s.heading, { flex: 1 }]}>
            {selected || "Note types & templates"}
          </Text>
        </View>
        {selected ? (
          <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 40 }}>
            {preview.error ? (
              <Text style={s.body}>{preview.error}</Text>
            ) : !preview.data ? (
              <Skeleton width="100%" height={210} />
            ) : preview.data.detail ? (
              <>
                <SavedCard detail={preview.data.detail} />
                <Button label={"Browse " + cards(preview.data.total)} press={() => browse(query)} />
              </>
            ) : (
              <Text style={s.sub}>
                {deck ? "No example cards in this deck." : "No saved cards use this type yet."}
              </Text>
            )}
          </ScrollView>
        ) : (
          <>
            <View style={[s.row, { flexWrap: "wrap" }]}>
              {(["note", "card"] as const).map((key) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: key === kind }}
                  onPress={() => choose(key)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 14,
                    justifyContent: "center",
                    backgroundColor: key === kind ? color.selected : color.surface,
                    borderRadius: 14,
                  }}
                >
                  <Text style={[s.sub, key === kind && { color: color.accent }]}>{kinds[key]}</Text>
                </Pressable>
              ))}
            </View>
            {catalog.error ? (
              <Text style={s.body}>{catalog.error}</Text>
            ) : !catalog.data ? (
              <Skeleton width="100%" height={160} />
            ) : (
              <FlatList
                key={kind}
                data={catalog.data}
                keyExtractor={(item) => item}
                renderItem={({ item }) => (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => select(item)}
                    style={({ pressed }) => [
                      s.item,
                      {
                        paddingHorizontal: 4,
                        backgroundColor: pressed ? color.surface : undefined,
                      },
                    ]}
                  >
                    <Icon
                      name={kind === "note" ? "doc.on.doc" : "rectangle.stack"}
                      tint={color.violet}
                    />
                    <Text style={[s.body, { flex: 1 }]}>{item}</Text>
                    <Icon name="chevron.right" size={14} tint={color.muted} />
                  </Pressable>
                )}
                ItemSeparatorComponent={() => <View style={s.line} />}
              />
            )}
          </>
        )}
      </View>
    </Modal>
  );
}
