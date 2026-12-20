import { InDeckLibrary } from "../../../src/layout";
import { TabStack } from "../../../src/ui";

export function LibraryStack() {
  return (
    <InDeckLibrary value={true}>
      <TabStack rootTitle="Decks" />
    </InDeckLibrary>
  );
}

export default LibraryStack;
