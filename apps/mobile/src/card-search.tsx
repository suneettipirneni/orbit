import { useEffect, useState } from "react";
import { requireNativeView } from "expo";
import {
  Pressable,
  ScrollView,
  Settings,
  StyleSheet,
  useWindowDimensions,
  Text,
  View,
  type ViewProps,
  type NativeSyntheticEvent,
} from "react-native";
import { searchTokens } from "./search-tokens";
import {
  completeTerm,
  completionTarget,
  searchSuggestions,
  searchTerms,
  type CollectionField,
} from "@orbit/contracts/search";
import { cardBrowser } from "./collection";
import { color, Icon, s } from "./ui";

function recent(recentKey: string): string[] {
  const entries = Settings.get(recentKey);
  return Array.isArray(entries) ? entries.filter((q) => typeof q === "string") : [];
}
function remember(text: string, recentKey: string) {
  const query = text.trim();
  if (query && query.length <= 2048)
    Settings.set({
      [recentKey]: [query, ...recent(recentKey).filter((q) => q !== query)].slice(0, 12),
    });
}

function useNames(field?: CollectionField) {
  const [catalog, set] = useState<{ field: string; names?: string[] }>();
  useEffect(() => {
    if (!field) return;
    let active = true;
    cardBrowser.filterValues(field).then(
      (names) => {
        if (active) set({ field, names });
      },
      () => {
        if (active) set({ field });
      },
    );
    return () => {
      active = false;
    };
  }, [field]);
  return catalog?.field === field ? catalog : undefined;
}

type SearchEvent = {
  event: "change" | "focus" | "blur" | "selection" | "submit";
  revision: number;
  text: string;
  tokens: string[];
  start: number;
  end: number;
};
const NativeSearch = requireNativeView<
  ViewProps & {
    value: ReturnType<typeof searchTokens> & { revision: number; submit: boolean; prompt: string };
    onSearch: (event: NativeSyntheticEvent<SearchEvent>) => void;
  }
>("OrbitAnki", "CardSearchView");

export function CardSearch({
  text,
  change,
  scope,
  clearScope,
  changes = false,
}: {
  text: string;
  change: (value: string) => void;
  scope?: string;
  clearScope?: () => void;
  changes?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const recentKey = changes ? "OrbitRecentChangeSearches" : "OrbitRecentCardSearches";
  const [editing, editDraft] = useState(false);
  const [focused, focus] = useState(false);
  const [revision, update] = useState(0);
  const [range, select] = useState({ start: 0, end: 0 });
  const [history, show] = useState<string[]>([]);
  const field = searchTokens(text, editing, changes);
  // Scope names have no colon, so UIKit can distinguish them from query tokens.
  if (scope) {
    field.tokens.unshift(scope);
    field.labels.unshift(scope);
  }
  const selected = range.start < range.end && range.start < field.tokens.length ? range.start : -1;
  const draft = field.text;
  const target =
    focused && selected < 0
      ? completionTarget(
          draft,
          searchTerms(draft),
          Math.max(0, range.start - field.tokens.length),
          Math.max(0, range.end - field.tokens.length),
        )
      : undefined;
  const catalog = useNames(target?.collection);
  const items = target ? searchSuggestions(target, catalog?.names, changes) : [];
  const showHistory = focused && selected < 0 && !text && history.length > 0;
  function handle({ nativeEvent: e }: NativeSyntheticEvent<SearchEvent>) {
    if (e.event === "focus") {
      focus(true);
      show(recent(recentKey));
    }
    if (e.event === "change" || e.event === "submit") {
      update(e.revision);
      editDraft(!!e.text);
      if (scope && !e.tokens.includes(scope)) clearScope?.();
      const query = [...e.tokens.filter((t) => t.includes(":")), e.text].filter(Boolean).join(" ");
      change(query);
      if (e.event === "submit") remember(query, recentKey);
    }
    if (e.event === "blur" || e.event === "submit") {
      focus(false);
      editDraft(false);
    }
    select({ start: e.start, end: e.end });
  }
  function choose(query: string) {
    change(query);
    remember(query, recentKey);
    editDraft(false);
    focus(false);
  }
  function adjust(edit: boolean) {
    const rest = field.tokens.slice();
    const [token] = rest.splice(selected, 1);
    if (token === scope) clearScope?.();
    const value = [...rest.filter((t) => t !== scope), draft, edit ? token : ""]
      .filter(Boolean)
      .join(" ");
    const next = searchTokens(value, true);
    const caret = next.tokens.length + Number(!!scope && token !== scope) + next.text.length;
    select({ start: caret, end: caret });
    editDraft(edit);
    change(value);
  }
  return (
    <View style={{ paddingHorizontal: changes ? 0 : 16, paddingTop: changes ? 0 : 6, gap: 6 }}>
      <NativeSearch
        style={{ height: Math.max(44, 20 + 20 * fontScale) }}
        value={{
          ...field,
          revision,
          submit: !focused,
          prompt: changes ? "Search changes" : "Search cards",
        }}
        onSearch={handle}
      />
      {focused && (selected >= 0 || items.length > 0 || target?.collection || showHistory) && (
        <ScrollView
          key={target?.key}
          horizontal
          keyboardShouldPersistTaps="always"
          style={{ flexGrow: 0 }}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
        >
          {selected >= 0 && (
            <>
              {field.tokens[selected] !== scope && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => adjust(true)}
                  style={styles.choice}
                >
                  <Icon name="pencil" size={15} />
                  <Text style={styles.label}>Edit filter</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => adjust(false)}
                style={styles.choice}
              >
                <Icon name="xmark" size={14} />
                <Text style={styles.label}>Remove filter</Text>
              </Pressable>
            </>
          )}
          {showHistory && (
            <Pressable
              accessibilityLabel="Clear recent searches"
              accessibilityRole="button"
              style={styles.clear}
              onPress={() => {
                Settings.set({ [recentKey]: [] });
                show([]);
              }}
            >
              <Icon name="trash" size={18} tint={color.muted} />
            </Pressable>
          )}
          {showHistory &&
            history.map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                accessibilityLabel={"Recent search, " + q}
                style={styles.choice}
                onPress={() => {
                  choose(q);
                }}
              >
                <Icon name="clock" size={14} />
                <Text numberOfLines={1} style={styles.label}>
                  {q}
                </Text>
              </Pressable>
            ))}
          {target &&
            items.map((item) => (
              <Pressable
                key={item.text}
                accessibilityRole="button"
                style={styles.choice}
                onPress={() => {
                  const insert = completeTerm(draft, target, item);
                  const next = [
                    ...field.tokens.filter((t) => t !== scope),
                    draft.slice(0, target.start) + insert + draft.slice(target.end),
                  ]
                    .filter(Boolean)
                    .join(" ");
                  if (item.complete) choose(next);
                  else {
                    change(next);
                    const caret = field.tokens.length + target.start + insert.length;
                    select({ start: caret, end: caret });
                  }
                }}
              >
                <Text style={styles.label}>{item.label}</Text>
              </Pressable>
            ))}
          {target?.collection && !items.length && (
            <Text style={s.sub}>
              {!catalog
                ? "Loading suggestions…"
                : !catalog.names
                  ? "Suggestions unavailable"
                  : "No matching names"}
            </Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { gap: 8, alignItems: "center" },
  clear: { alignItems: "center", justifyContent: "center", width: 44, minHeight: 44 },
  choice: {
    ...s.row,
    gap: 7,
    backgroundColor: color.selected,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  label: { ...s.sub, fontWeight: "600", color: color.blue },
});
