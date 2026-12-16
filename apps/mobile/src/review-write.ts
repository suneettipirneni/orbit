// Serialize undo behind the grade it targets. The native commit feed
// refreshes the library independently of this command's lifetime.
export const reviewWrite = { lane: "review" };
