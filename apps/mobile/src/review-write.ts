import { collection } from "@orbit/study-sync";

// iOS reveals the library underneath the closing review before it regains
// focus. Refresh its counts when the local grade, burial or undo commits,
// even with sync turned off. Keep these writes in order so undo always
// follows the grade it targets.
export const reviewWrite = { ...collection.mutationOptions(), lane: "review" };
