import { useButtonAction, withCleanup } from "@orbit/react-hooks";
import { useState } from "react";
import { Alert } from "react-native";
import { cards, study, report } from "./collection";
import { useCollectionWrite } from "./use-collection-write";

type Target = "deck" | "note";
type Preview = { revision: string; path?: string; deleted: number; returned: number };

function confirm(target: Target, preview: Preview, clear: boolean) {
  const title =
    target === "note" ? "Delete note?" : (clear ? "Clear " : "Delete ") + preview.path + "?";
  const message = [
    target === "note"
      ? "This removes the note."
      : clear
        ? "This clears the default deck and removes its subdecks."
        : "This removes the deck and its subdecks.",
    cards(preview.deleted) + " will be deleted.",
    preview.returned ? cards(preview.returned) + " will return to their home decks." : "",
  ]
    .filter(Boolean)
    .join(" ");
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: clear ? "Clear" : "Delete", style: "destructive", onPress: () => resolve(true) },
      ],
      { onDismiss: () => resolve(false) },
    );
  });
}

// Hold a single dialog claim, not a database lock or React transition.
// Downloads and live queries can continue while the user decides. The
// collection owner rechecks this exact revision at the point of deletion.
export function useDeletion(target: Target, onDeleted: () => void) {
  const { openDialog } = useButtonAction();
  const write = useCollectionWrite();
  const [pending, setPending] = useState(false);
  function remove(id: string) {
    return openDialog(async (signal) => {
      setPending(true);
      const clear = target === "deck" && id === "1";
      await withCleanup(
        async () => {
          try {
            const preview: Preview = JSON.parse(await study.deletionPreview(target, id));
            if (signal.aborted) return;
            const approved = await confirm(target, preview, clear);
            if (!approved) return;
            if (signal.aborted) return;
            await write(() => study.confirmDeletion(target, id, preview.revision));
            if (!signal.aborted) onDeleted();
          } catch (error) {
            if (!signal.aborted) report(error);
          }
        },
        () => {
          if (!signal.aborted) setPending(false);
        },
      );
    });
  }
  return { pending, remove };
}
