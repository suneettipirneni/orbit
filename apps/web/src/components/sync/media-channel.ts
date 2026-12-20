// BroadcastChannel skips the sending object, even in the same window.
// Keep one endpoint per workspace session for both sending and receiving.
// A separate endpoint on each review frame still hears its own workspace's
// downloads. Only local dependency keys cross this channel, never file bytes.
export const mediaChannel = "orbit:review-media";
