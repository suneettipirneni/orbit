import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Button } from "@orbit/ui/button";
import { Mic, Square, X } from "lucide-react";
import type { InsertionTools } from "./attachment-tools";
import { uploadSound } from "./upload-sound";
import { useRecording } from "./use-recording";

export function RecordingControl({ disabled, remember, insert, busy, report }: InsertionTools) {
  const recorder = useRecording({
    busy,
    report,
    onFile: async (file) => insert(await uploadSound(file)),
  });
  if (recorder.pending || recorder.elapsed !== null) {
    const elapsed = recorder.elapsed ?? 0;
    return (
      <div className="recording-controls">
        <span>
          {recorder.elapsed !== null ? (
            "Recording " + Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0")
          ) : (
            <Skeleton
              role="status"
              aria-label={recorder.waitingForPermission ? "Opening microphone" : "Attaching audio"}
              className="h-3 w-28"
            />
          )}
        </span>
        {recorder.elapsed !== null && (
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            aria-label="Stop and insert recording"
            title="Stop and insert recording"
            onClick={recorder.finish}
          >
            <Square />
          </Button>
        )}
        {(recorder.elapsed !== null || recorder.waitingForPermission) && (
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            aria-label="Cancel recording"
            title="Cancel recording"
            onClick={recorder.cancel}
          >
            <X />
          </Button>
        )}
      </div>
    );
  }
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      aria-label="Record audio"
      title="Record audio"
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      action={() => {
        if (remember()) return recorder.start();
      }}
    >
      <Mic />
    </Button>
  );
}
