import test from "node:test";

// Keep restart correctness in the regular browser suite even when the
// longer performance matrix is skipped. Twenty offline grades reach
// the default daily limit. The fixture grants one more turn so the
// resumed answer also tests that the saved deck override survived.
test(
  "offline study resumes on the next question and accepts its answer after reconnect",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 45000 },
  async (t) => {
    const { runReview } = await import("./review-run.ts");
    await runReview(t, "offline", false, 20, 1);
  },
);

// Mature reviews have a separate daily cap and a different scheduling
// path. Use the full history here so treating old grades as today's work
// cannot silently pass a check on a collection of new cards.
test(
  "offline study reopens at the review limit with a million past answers",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 120000 },
  async (t) => {
    const { largeLibrary } = await import("./review-library.ts");
    const { runReview } = await import("./review-run.ts");
    await runReview(t, "offline", false, 200, 1, largeLibrary(t));
  },
);
