import { Choice } from "./history-choice";
import { useMemo, useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { cardKey, type CardRef } from "@orbit/contracts/study-sets";
import { DatePicker, Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { Button, color, s } from "./ui";
import { CardSearch } from "./card-search";
import { cards } from "./collection";

import { HistoryRow } from "./history-row";
import { useChangeSearch } from "./use-change-search";
import { category, historyPeriod, filterHistory, type HistoricalChange } from "./history-window";
export type { HistoricalChange } from "./history-window";
const durations = { "1 hour": 1, "24 hours": 24, "7 days": 168, "30 days": 720 };
interface TimeMachineProps {
  /** Handlers shared by the rendered rows. */
  events: HistoricalChange[];
  /** Study sets available to the current profile. */
  sets: { name: string; refs: CardRef[] }[];
  /** Opens the selected cards for review. */
  review: (refs: CardRef[]) => void;
  /** Clears the current selection or value. */
  clear: () => void;
}

export function TimeMachine({ events, sets, review, clear }: TimeMachineProps) {
  const [query, search] = useState("");
  const result = useChangeSearch(query);
  const [now] = useState(Date.now);
  const [setName, scopeTo] = useState("");
  const [hours, setHours] = useState(24);
  const [bucket, pick] = useState<number>();
  const [net, toggle] = useState(true);
  const [type, filter] = useState("All");
  const [custom, dates] = useState<{ from: number; to: number }>();
  const until = custom?.to ?? now;
  const duration = custom ? custom.to - custom.from : hours * 3600000;
  function range(from: number, to: number) {
    pick(undefined);
    filter("All");
    dates({ from, to });
  }
  const matches = result.match;
  // Searching can render once per keystroke and again when the predicate
  // resolves. Neither changes the time buckets or the net change journal.
  const window = useMemo(() => {
    const selected = sets.find((set) => set.name === setName);
    const members = selected && new Set(selected.refs.map(cardKey));
    return historyPeriod(events, { until, duration, members, setName, bucket, net });
  }, [events, sets, setName, until, duration, bucket, net]);
  const { bins, period, activity, counts, rows, start, end } = window;
  const { visible, refs } = filterHistory(window, { type, query, matches });
  const date = (ms: number) =>
    new Date(ms).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      data={visible}
      keyExtractor={(row, i) =>
        net ? JSON.stringify([cardKey(row.ref), row.field, start, end, setName]) : String(i)
      }
      contentContainerStyle={s.page}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <CardSearch
            changes
            text={query}
            change={(text) => {
              filter("All");
              search(text);
            }}
          />
          {sets.length > 0 && (
            <View style={s.between}>
              <Text style={s.label}>Study set</Text>
              <Host style={{ flex: 1, height: 36 }} alignment="trailing">
                <Picker
                  label="Study set"
                  selection={setName}
                  modifiers={[pickerStyle("menu")]}
                  onSelectionChange={(name) => {
                    scopeTo(name);
                    filter("All");
                    pick(undefined);
                  }}
                >
                  <Option modifiers={[tag("")]}>Entire collection</Option>
                  {sets.map((set) => (
                    <Option key={set.name} modifiers={[tag(set.name)]}>
                      {set.name}
                    </Option>
                  ))}
                </Picker>
              </Host>
            </View>
          )}
          <View style={[s.row, { gap: 6, flexWrap: "wrap" }]}>
            {Object.entries(durations).map(([key, h]) => (
              <Choice
                key={key}
                title={key}
                active={!custom && hours === h}
                choose={() => {
                  dates(undefined);
                  setHours(h);
                  pick(undefined);
                  filter("All");
                }}
              />
            ))}
            <Choice title="Dates" active={!!custom} choose={() => range(until - duration, until)} />
          </View>
          {custom &&
            (["from", "to"] as const).map((key) => (
              <Host key={key} matchContents={{ vertical: true }} style={{ width: "100%" }}>
                <DatePicker
                  title={key === "from" ? "From" : "To"}
                  selection={new Date(custom[key])}
                  range={{
                    start: new Date(key === "from" ? now - 720 * 3600000 : custom.from + 1),
                    end: new Date(key === "from" ? custom.to - 1 : now),
                  }}
                  displayedComponents={["date", "hourAndMinute"]}
                  onDateChange={(selected) => {
                    const value = new Date(selected);
                    value.setSeconds(key === "from" ? 0 : 59, key === "from" ? 0 : 999);
                    const from =
                      key === "from" ? Math.max(now - 720 * 3600000, +value) : custom.from;
                    const to = key === "to" ? Math.min(now, +value) : custom.to;
                    if (from < to) range(from, to);
                  }}
                />
              </Host>
            ))}
          <View style={{ backgroundColor: color.surface, padding: 16, borderRadius: 14, gap: 9 }}>
            <View style={s.between}>
              <Text style={s.label}>
                {period.length} {period.length === 1 ? "event" : "events"}
              </Text>
            </View>
            <Text style={s.sub}>
              {date(start)} → {date(end)}
            </Text>
            {bins.some(Boolean) && (
              <>
                {" "}
                <View style={{ height: 72, flexDirection: "row", gap: 3 }}>
                  {bins.map((count, i) => (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      accessibilityLabel={
                        date(until - duration + (i * duration) / 24) + ", " + count + " events"
                      }
                      accessibilityState={{ selected: i === bucket }}
                      onPress={() => {
                        pick(i === bucket ? undefined : i);
                        filter("All");
                      }}
                      style={{ flex: 1, justifyContent: "flex-end" }}
                    >
                      <View
                        style={{
                          height: count ? Math.max(3, (70 * count) / Math.max(...bins)) : 1,
                          backgroundColor:
                            count && (bucket === undefined || bucket === i)
                              ? color.blue
                              : color.line,
                          borderRadius: 4,
                        }}
                      />
                    </Pressable>
                  ))}
                </View>
                <Text style={s.caption}>Tap a bar to isolate a period. Tap again to reset.</Text>
              </>
            )}
          </View>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Choice
              title="Net changes"
              active={net}
              choose={() => {
                toggle(true);
                filter("All");
              }}
            />
            <Choice
              title="All events"
              active={!net}
              choose={() => {
                toggle(false);
                filter("All");
              }}
            />
          </View>
          {rows.length > 0 && (
            <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
              {["All", ...new Set(rows.map(category))].map((key) => (
                <Choice key={key} title={key} active={type === key} choose={() => filter(key)} />
              ))}
            </ScrollView>
          )}
          {refs.length > 0 ? (
            <Button label={"Review " + cards(refs.length)} press={() => review(refs)} />
          ) : (
            <Text style={s.sub}>
              {result.error ||
                (query.trim() && !matches ? "Searching…" : "No matching changes in this period.")}
            </Text>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <HistoryRow
          item={item}
          date={date}
          count={counts.get(cardKey(item.ref) + item.field) ?? 1}
          events={activity.get(cardKey(item.ref))}
        />
      )}
      ListFooterComponent={
        events.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            style={{ paddingVertical: 16 }}
            onPress={() =>
              Alert.alert(
                "Clear Time Machine?",
                "Remove history for the entire profile, including Unsuspended today. Cards and saved sets stay intact.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Clear history", style: "destructive", onPress: clear },
                ],
              )
            }
          >
            <Text style={[s.label, { color: color.red }]}>Clear history…</Text>
          </Pressable>
        ) : undefined
      }
    />
  );
}
