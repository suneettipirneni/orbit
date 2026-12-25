import { Choice } from "./history-choice";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { color, Icon, s } from "./ui";

import type { HistoricalChange } from "./history-window";
interface HistoryRowProps {
  /** Entry being rendered. */
  item: HistoricalChange;
  /** Formats the timestamp for display in the history row. */
  date: (time: number) => string;
  /** Number of items represented by this entry. */
  count: number;
  /** Handlers shared by the rendered rows. */
  events?: HistoricalChange[];
}

export function HistoryRow({ item, date, count, events }: HistoryRowProps) {
  const [expanded, toggle] = useState(false);
  const [whole, setWhole] = useState(false);
  const [limit, show] = useState(5);
  const title = item.title || "Unavailable card";
  const single = count === 1;
  const all = single || whole;
  const steps =
    expanded && events ? (all ? events : events.filter((e) => e.field === item.field)) : [];
  return (
    <View style={{ gap: 3, paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line }}>
      <Text style={s.label} numberOfLines={2}>
        {title}
      </Text>
      <Text style={s.body}>
        {item.field} · {item.before} → {item.after}
      </Text>
      <Text style={s.caption}>
        {date(item.time)} · {item.source}
      </Text>
      {events && events.length > 1 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={(expanded ? "Hide" : "Show") + " history for " + title}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9 }}
          onPress={() => {
            toggle(!expanded);
            setWhole(false);
            show(5);
          }}
        >
          <Icon size={11} name={expanded ? "chevron.down" : "chevron.right"} />
          <Text style={[s.caption, { color: color.accent }]}>
            {single ? "Card history · " + events.length : count + " events"}
          </Text>
        </Pressable>
      )}
      {expanded && events && (
        <>
          {!single && events.length > count && (
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <Choice
                title="This change"
                active={!whole}
                choose={() => {
                  setWhole(false);
                  show(5);
                }}
              />
              <Choice
                title={"Whole card · " + events.length}
                active={whole}
                choose={() => {
                  setWhole(true);
                  show(5);
                }}
              />
            </View>
          )}
          {steps.slice(0, limit).map((event, index) => (
            <View key={index} style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ width: 14, alignItems: "center" }}>
                {index > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      top: 0,
                      height: 10,
                      width: 1,
                      backgroundColor: color.line,
                    }}
                  />
                )}
                {index + 1 < steps.length && (
                  <View
                    style={{
                      position: "absolute",
                      top: 10,
                      bottom: 0,
                      width: 1,
                      backgroundColor: color.line,
                    }}
                  />
                )}
                <View
                  style={{
                    width: 7,
                    height: 7,
                    marginTop: 6,
                    borderRadius: 4,
                    backgroundColor: index + 1 === steps.length ? color.accent : color.muted,
                  }}
                />
              </View>
              <View style={{ gap: 3, flex: 1, paddingBottom: 12 }}>
                <Text style={s.caption}>
                  {date(event.time)} · {event.source}
                </Text>
                <Text style={s.body}>
                  {all ? event.field + " · " : ""}
                  {event.before} → {event.after}
                </Text>
              </View>
            </View>
          ))}
          {limit < steps.length && (
            <Pressable
              accessibilityRole="button"
              onPress={() => show(limit + 5)}
              style={{ padding: 8 }}
            >
              <Text style={[s.caption, { color: color.accent }]}>
                Show next {Math.min(steps.length - limit, 5)}{" "}
                {steps.length - limit === 1 ? "event" : "events"}
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
