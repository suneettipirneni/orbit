import { InDeckLibrary } from "../../../src/layout";
import { TabStack } from "../../../src/ui";

export default function LibraryStack() {
  return (
    <InDeckLibrary value={true}>
      <TabStack rootTitle="Decks" />
    </InDeckLibrary>
  );
}
