import { withCleanup } from "@orbit/react-hooks";
import { startAudioEncoder } from "./audio-encoder";
import { useEffect, useRef, useState } from "react";

interface Capture {
  /** Stream of changes being synchronized. */
  stream?: MediaStream;
  /** Active recording session. */
  recorder?: MediaRecorder;
  /** Interval handle for stopping periodic capture. */
  timer?: ReturnType<typeof setInterval>;
}
function release(capture: Capture) {
  clearInterval(capture.timer);
  if (capture.recorder?.state === "recording") capture.recorder.stop();
  capture.stream?.getTracks().forEach((track) => track.stop());
}
export function useRecording({
  onFile,
  busy,
  report,
}: {
  onFile: (file: File) => Promise<void>;
  busy: (busy: boolean) => void;
  report: (message: string) => void;
}) {
  const current = useRef<Capture | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [phase, setPhase] = useState<"idle" | "permission" | "recording" | "saving">("idle");
  useEffect(
    () => () => {
      const capture = current.current;
      current.current = null;
      if (capture) release(capture);
    },
    [],
  );
  function cancel() {
    const capture = current.current;
    current.current = null;
    if (capture) release(capture);
    setElapsed(null);
    setPhase("idle");
    busy(false);
  }
  async function start() {
    if (current.current) return;
    const capture: Capture = {};
    current.current = capture;
    setPhase("permission");
    busy(true);
    report("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        cancel();
        report("Recording is unavailable. Attach an audio file instead.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      capture.stream = stream;
      if (current.current !== capture) {
        release(capture);
        return;
      }
      const { recorder, extension } = startAudioEncoder(stream);
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (current.current === capture) {
          cancel();
          report("The microphone recording failed.");
        }
      };
      recorder.onstop = async () => {
        if (current.current !== capture) return;
        release(capture);
        setElapsed(null);
        setPhase("saving");
        await withCleanup(
          async () => {
            try {
              const file = new File(
                chunks,
                "Recording-" + new Date().toISOString().replace(/[:.]/g, "-") + "." + extension,
                { type: recorder.mimeType },
              );
              if (!file.size) return report("No audio was recorded.");
              await onFile(file);
            } catch (error) {
              if (current.current === capture)
                report(error instanceof Error ? error.message : "Could not attach the recording.");
            }
          },
          () => {
            if (current.current === capture) cancel();
          },
        );
      };
      const started = performance.now();
      capture.timer = setInterval(
        () => setElapsed(Math.floor((performance.now() - started) / 1000)),
        500,
      );
      setElapsed(0);
      setPhase("recording");
    } catch (error) {
      if (current.current !== capture) return;
      cancel();
      report(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone access was denied."
          : error instanceof Error
            ? error.message
            : "Could not start recording.",
      );
    }
  }
  return {
    start,
    cancel,
    elapsed,
    pending: phase === "permission" || phase === "saving",
    waitingForPermission: phase === "permission",
    finish: () => {
      if (current.current?.recorder?.state === "recording") current.current.recorder.stop();
    },
  };
}
