import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Extend the pinned RPC so staged fits and their date share Anki's transaction. */
export function prepareBatchOptimization(source: string) {
  const patches = [
    {
      path: "rslib/src/deckconfig/update.rs",
      before: "            fsrs_health_check: true,\n",
      after: "            fsrs_health_check: true,\n            record_fsrs_optimization: false,\n",
      matches: 2,
    },
    {
      path: "rslib/src/deckconfig/update.rs",
      before: "    pub fsrs_health_check: bool,\n}",
      after: "    pub fsrs_health_check: bool,\n    pub record_fsrs_optimization: bool,\n}",
    },
    {
      path: "rslib/src/deckconfig/service.rs",
      before: "            fsrs_health_check: c.fsrs_health_check,\n",
      after:
        "            fsrs_health_check: c.fsrs_health_check,\n            record_fsrs_optimization: c.record_fsrs_optimization,\n",
    },
    {
      path: "proto/anki/deck_config.proto",
      before: "  bool fsrs_health_check = 11;\n}",
      after:
        "  bool fsrs_health_check = 11;\n" +
        "  // Orbit: staged batch results were fitted before this save.\n" +
        "  bool record_fsrs_optimization = 12;\n}",
    },
    {
      path: "rslib/src/deckconfig/update.rs",
      before: "        // add/update provided configs\n",
      after:
        "        // Orbit: record staged batch fitting in the same undoable transaction.\n" +
        "        if req.record_fsrs_optimization {\n" +
        '            require!(req.fsrs, "FSRS must be enabled");\n' +
        "            let today = self.timing_today()?.days_elapsed as i32;\n" +
        "            self.set_config_i32_inner(I32ConfigKey::LastFsrsOptimize, today)?;\n" +
        "        }\n\n" +
        "        // add/update provided configs\n",
    },
  ];
  for (const patch of patches) {
    const path = join(source, patch.path);
    const content = readFileSync(path, "utf8");
    if (content.includes(patch.after)) continue;
    if (content.split(patch.before).length !== (patch.matches ?? 1) + 1)
      throw Error(`Pinned batch optimization patch no longer matches ${patch.path}`);
    writeFileSync(path, content.replaceAll(patch.before, patch.after));
  }
}
