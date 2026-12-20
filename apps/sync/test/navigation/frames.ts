import type { Page } from "playwright-core";

interface TraceEvent {
  /** Name emitted by the trace producer. */
  name: string;
  /** Process identifier in the trace. */
  pid: number;
  /** Thread identifier in the trace. */
  tid: number;
  /** Trace timestamp in microseconds. */
  ts: number;
  /** Event duration in microseconds. */
  dur?: number;
  /** Phase code in the Chrome trace event format. */
  ph?: string;
  /** Additional data recorded with the trace event. */
  args?: {
    id?: string;
    begin_frame_id?: number | { sequence_number?: number };
    animation_frame_timing_info?: { begin_frame_id?: { sequence_number?: number } };
  };
}

// Trace timestamps are microseconds. A click may be inside the frame that
// paints it. Presentation can arrive after another click or out of order.
export function frameSamples(events: TraceEvent[], destination: "library" | "browser") {
  const prefix = "orbit-nav:" + destination + ":";
  const clicks = events.filter((e) => e.name.startsWith(prefix) && e.name.endsWith(":click"));
  const dom: number[] = [],
    main: number[] = [],
    presentation: number[] = [];
  const first = clicks[0];
  if (!first) return { clicks: 0, dom, main, presentation };
  const thread = events
    .filter((e) => e.pid === first.pid && e.tid === first.tid)
    .sort((a, b) => a.ts - b.ts);
  const marks = new Map(thread.filter((e) => e.name.startsWith(prefix)).map((e) => [e.name, e.ts]));
  const shown = new Map<string, number>();
  const animations = new Map<number, string>();
  for (const e of thread) {
    const args = e.args;
    if (!args?.id) continue;
    const sequence = args.animation_frame_timing_info?.begin_frame_id?.sequence_number;
    if (e.name === "AnimationFrame" && e.ph === "b" && sequence) animations.set(sequence, args.id);
    if (
      e.name === "AnimationFrame::Presentation" &&
      typeof args.begin_frame_id === "object" &&
      args.begin_frame_id.sequence_number
    )
      shown.set(args.id, e.ts);
  }
  for (const click of clicks) {
    const key = click.name.slice(0, -5);
    const ready = marks.get(key + "dom"),
      end = marks.get(key + "end");
    if (ready === undefined || end === undefined || ready < click.ts || ready >= end) continue;
    dom.push((ready - click.ts) / 1000);
    const paint = thread.find((e) => e.name === "Paint" && e.ts >= ready && e.ts < end);
    if (!paint) continue;
    const frame = thread.find(
      (e) =>
        e.name === "ProxyMain::BeginMainFrame" &&
        e.ts <= paint.ts &&
        e.ts + (e.dur ?? 0) > paint.ts,
    );
    if (!frame) continue;
    const finish = frame.ts + frame.dur!;
    main.push((finish - click.ts) / 1000);
    // AnimationFrame can start before BeginMainFrame. Use its sequence to
    // identify the animation, then the animation id to find presentation.
    const sequence = frame.args?.begin_frame_id;
    const id = typeof sequence === "number" && animations.get(sequence);
    const timestamp = id && shown.get(id);
    if (timestamp && timestamp >= finish) presentation.push((timestamp - click.ts) / 1000);
  }
  return { clicks: clicks.length, dom, main, presentation };
}

export async function traceFrames(page: Page) {
  const session = await page.context().newCDPSession(page);
  const events: TraceEvent[] = [];
  session.on("Tracing.dataCollected", ({ value }) => {
    // Playwright types trace records as string maps. Chrome also supplies
    // numeric timestamps and nested arguments, which vary by trace category.
    for (const e of value as unknown as TraceEvent[]) {
      if (
        e.name.startsWith("orbit-nav:") ||
        e.name === "ProxyMain::BeginMainFrame" ||
        e.name === "AnimationFrame::Presentation" ||
        (e.name === "AnimationFrame" && e.ph === "b") ||
        (e.name === "Paint" && e.ph === "X")
      )
        events.push(e);
    }
  });
  await session.send("Tracing.start", {
    categories: "devtools.timeline,blink.user_timing,benchmark",
    transferMode: "ReportEvents",
  });
  return async () => {
    const complete = new Promise<boolean>((resolve) =>
      session.once("Tracing.tracingComplete", (e) => resolve(!!e.dataLossOccurred)),
    );
    await session.send("Tracing.end");
    const lost = await complete;
    await session.detach();
    if (lost) throw Error("Incomplete Chrome trace. Reduce ORBIT_NAV_SAMPLES.");
    return events;
  };
}
