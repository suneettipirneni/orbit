import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { validateCustomScheduling } from "@orbit/anki-renderer/node";

export function customSchedulingCommands(core: CoreCollection, profile: string) {
  const read = () =>
    core.invoke<{ val: string }>("GetConfigString", { key: "CARD_STATE_CUSTOMIZER" }).val;
  return {
    customScheduling() {
      return { source: read() };
    },
    saveCustomScheduling(input: Commands["saveCustomScheduling"]["input"]) {
      if (
        input.profile !== profile ||
        typeof input.previous !== "string" ||
        typeof input.source !== "string" ||
        input.source.length > 200000
      )
        throw Error("Check the custom scheduling script and active profile.");
      const current = read();
      if (current !== input.previous && current !== input.source)
        throw Error("Custom scheduling changed. Reopen the editor to load the current rules.");
      validateCustomScheduling(input.source);
      if (current !== input.source)
        core.invoke("SetConfigString", {
          key: "CARD_STATE_CUSTOMIZER",
          value: input.source,
          undoable: true,
        });
      return null;
    },
  };
}
