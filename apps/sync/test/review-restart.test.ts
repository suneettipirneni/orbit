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
