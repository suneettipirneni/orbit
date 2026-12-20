import { describeRetainedAnswers, useConflicts } from "@orbit/study-sync/react";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { Button, s } from "./ui";

// Keep the schedule and daily review totals tied to the accepted history.
// Only the card ID crosses the navigation boundary. The comparison screen
// rereads the journal in case another device has already decided.
interface RetainedAnswersProps {
  /** Identifier of the card in the collection. */
  cardId: string;
}

export function RetainedAnswers({ cardId }: RetainedAnswersProps) {
  const { data, error, refresh } = useConflicts(cardId);
  const summary = describeRetainedAnswers(data);
  if (error) return <Button secondary label="Retry checking saved answers" press={refresh} />;
  if (!summary) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.body}>Saved separately · Excluded from review totals</Text>
      <Text style={s.sub}>{summary}</Text>
      <Button
        secondary
        label="Compare answers"
        press={() => router.push({ pathname: "/conflicts", params: { card: cardId } })}
      />
    </View>
  );
}
