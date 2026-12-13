import { TabStack } from "../../../src/ui";
import { useStudyLayout } from "../../../src/layout";

export default function DeckStack() {
  const { pad } = useStudyLayout();
  return <TabStack rootTitle={pad ? "Today" : "Decks"} />;
}
