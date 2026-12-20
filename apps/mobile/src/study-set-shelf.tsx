import { Pressable, ScrollView, Text, View } from "react-native";
import { withMembers, type useStudyShelf } from "./use-study-shelf";
import { resolveReview, type Review } from "./study-set-review";
import { cards } from "./collection";
import { Button, color, Icon, s } from "./ui";
import { OrbitPlanet } from "./artwork";

export const recentSetName = "Unsuspended today";
export function ShelfLink({
  label,
  press,
  danger,
}: {
  label: string;
  press: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={press}
      style={{ minHeight: 44, justifyContent: "center" }}
    >
      <Text style={[s.label, { color: danger ? color.red : color.blue }]}>{label}</Text>
    </Pressable>
  );
}

type ShelfProps = Pick<ReturnType<typeof useStudyShelf>, "shelf" | "deleted" | "restore"> & {
  busy: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  explore: () => Promise<void>;
  pick: () => Promise<void>;
  present: (review: Review) => void;
  select: () => void;
};

export function StudySetShelf({
  shelf,
  deleted,
  restore,
  busy,
  run,
  explore,
  pick,
  present,
  select,
}: ShelfProps) {
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Button
        label="Time Machine"
        secondary
        icon="clock.arrow.circlepath"
        action={() => run(explore)}
      />
      <Button
        label="Open study set"
        secondary
        icon="folder"
        action={() => run(pick)}
        disabled={busy}
      />
      {shelf?.map((item) => (
        <Pressable
          key={item.id ?? item.name}
          accessibilityRole="button"
          style={[
            s.between,
            s.panel,
            { minHeight: 58, paddingHorizontal: 14, paddingVertical: 10 },
          ]}
          onPress={() =>
            void run(async () => present(await resolveReview(await withMembers(item))))
          }
        >
          <Icon name={item.name === recentSetName ? "calendar" : "folder.fill"} />
          <Text style={[s.label, { flex: 1 }]}>{item.name}</Text>
          <Text style={s.sub}>{cards(item.count ?? item.refs.length)}</Text>
          <Icon name="chevron.right" size={14} />
        </Pressable>
      ))}
      {!!deleted?.length && (
        <View style={{ gap: 8 }}>
          <Text style={s.heading}>Recently deleted</Text>
          <Text style={s.sub}>Restore a set for 30 days after deletion.</Text>
          {deleted.map(({ id, name, deletedAt }) => (
            <ShelfLink
              key={id}
              label={"Restore " + name}
              press={() =>
                void run(async () => {
                  if (id && deletedAt) {
                    await restore(id, deletedAt);
                  }
                })
              }
            />
          ))}
        </View>
      )}
      {shelf?.length === 1 && !deleted?.length && (
        <View style={[s.center, { gap: 10 }]}>
          <OrbitPlanet />
          <Text style={[s.heading, { textAlign: "center" }]}>Study across decks</Text>
          <Text style={[s.sub, { textAlign: "center" }]}>
            Save a group of cards or share it with someone studying the same deck.
          </Text>
        </View>
      )}
      <Button label="Select cards" icon="checkmark.circle" press={select} />{" "}
    </ScrollView>
  );
}
