import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Text, View, useWindowDimensions } from "react-native";
import { Cover } from "./artwork";
import { grades } from "./collection";
import type { SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { db, message, report, type Detail } from "./collection";
import { ReadingCard } from "./face";
import { Count, Icon, Page, Pending, State, color, gradeColors, s } from "./ui";

export default function Card() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, set] = useState<Detail>();
  const [error, fail] = useState("");

  useFocusEffect(
    useCallback(() => {
      let current = true;
      db.detail(id).then(
        (raw) => {
          if (current) {
            set(JSON.parse(raw));
            fail("");
          }
        },
        (e) => {
          if (current) fail(message(e));
        },
      );
      return () => {
        current = false;
      };
    }, [id]),
  );
  const noteID = detail?.draft.id;
  function remove() {
    if (!noteID) return;
    Alert.alert("Delete note?", "All cards generated from this note will also be removed.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => db.deleteNote(noteID).then(() => router.back(), report),
      },
    ]);
  }
  return (
    <>
      <Stack.Screen
        options={{
          title: "Card",
          headerTransparent: false,
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="pencil"
          accessibilityLabel="Edit note"
          onPress={() => router.push({ pathname: "/editor", params: { card: id } })}
          disabled={!noteID}
        />
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="Card options" disabled={!noteID}>
          <Stack.Toolbar.MenuAction
            icon="rectangle.stack"
            onPress={() =>
              detail && router.navigate({ pathname: "/deck", params: { id: detail.draft.deckID } })
            }
          >
            Show deck
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive onPress={remove}>
            Delete note
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {detail && !error ? (
        <Page>
          <ReadingCard face={detail.face} revealed compact />
          <View style={[s.panel, s.pad]}>
            <Property icon="square.stack.3d.up" title="Deck">
              <Cover name={detail.deck} width={17} />
              <Text style={[s.body, { fontSize: 15, flexShrink: 1 }]}>
                {detail.deck?.replaceAll("::", " › ")}
              </Text>
            </Property>
            <Property icon="circle.dotted" title="State">
              <State queue={detail.queue} />
            </Property>
            {detail.interval > 0 && (
              <Property icon="calendar" title="Interval">
                <Text style={s.body}>
                  {detail.interval} {detail.interval === 1 ? "day" : "days"}
                </Text>
              </Property>
            )}
            <Property icon="tag" title="Tags">
              {detail.draft.tags ? (
                detail.draft.tags.split(" ").map((t) => (
                  <Text
                    key={t}
                    style={[
                      s.caption,
                      {
                        backgroundColor: color.raised,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                        borderRadius: 6,
                        overflow: "hidden",
                        color: color.text,
                      },
                    ]}
                  >
                    {t}
                  </Text>
                ))
              ) : (
                <Text style={s.sub}>None</Text>
              )}
            </Property>
          </View>

          <View style={s.line} />
          <View style={{ gap: 12 }}>
            <View style={s.between}>
              <View style={[s.row, { gap: 7 }]}>
                <Text style={s.heading}>Review history</Text>
                <Count n={detail.reviews} />
              </View>
              <Text style={s.sub}>
                {detail.lapses} {detail.lapses === 1 ? "lapse" : "lapses"}
              </Text>
            </View>
            {!detail.history?.length && <Text style={s.sub}>No recorded reviews.</Text>}
            {detail.history?.map((entry) => {
              const time = new Date(entry.timestamp);
              return (
                <View
                  key={entry.timestamp}
                  style={[
                    s.between,
                    { borderBottomWidth: 0.5, borderColor: color.line, paddingBottom: 12 },
                  ]}
                >
                  <View style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
                    <Text style={[s.body, { fontSize: 14 }]}>
                      {time.toLocaleDateString("en", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </Text>
                    <Text style={s.caption}>
                      {time.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}
                    </Text>
                  </View>
                  <Text
                    style={[
                      s.caption,
                      {
                        color: gradeColors[entry.rating - 1] ?? color.muted,
                        textTransform: "capitalize",
                      },
                    ]}
                  >
                    {grades[entry.rating - 1] ?? "Manual"}
                  </Text>
                  <Text style={s.sub}>{(entry.milliseconds / 1000).toFixed(1)} s</Text>
                </View>
              );
            })}
            {detail.reviews > 30 && <Text style={s.sub}>Showing the latest 30 entries.</Text>}
          </View>
        </Page>
      ) : (
        <Pending error={error} />
      )}
    </>
  );
}
function Property({
  icon,
  title,
  children,
}: {
  icon: SFSymbol;
  title: string;
  children: ReactNode;
}) {
  const stack = useWindowDimensions().fontScale > 1.4;
  return (
    <View style={stack ? { gap: 7 } : s.row}>
      <View style={[s.row, { width: stack ? undefined : 95, gap: 8 }]}>
        <Icon name={icon} tint={color.muted} size={15} />
        <Text style={s.sub}>{title}</Text>
      </View>
      <View style={[s.row, { flex: stack ? undefined : 1, gap: 7, flexWrap: "wrap" }]}>
        {children}
      </View>
    </View>
  );
}
