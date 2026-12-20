import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { useAsyncRead } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import { X } from "lucide-react";
import { attachment } from "../../lib/api";
import { isVideo } from "./sound-tags";

async function loadAttachment(name: string, signal: AbortSignal) {
  const blob = await (await attachment(name, undefined, signal)).blob();
  if (signal.aborted) throw signal.reason;
  const url = URL.createObjectURL(blob);
  signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
  return url;
}
interface AttachmentPlayerProps {
  /** File name within the selected source. */
  name: string;
  /** Dismisses the current surface. */
  close: () => void;
}

export function AttachmentPlayer({ name, close }: AttachmentPlayerProps) {
  const { source, error } = useAsyncRead(loadAttachment, name);
  const [unsupported, setUnsupported] = useState(false);
  const Player = isVideo(name) ? "video" : "audio";
  return (
    <section className="attachment-player" aria-label={"Preview " + name}>
      <header>
        <strong>{name}</strong>
        <Button variant="ghost" type="button" onClick={close} aria-label="Close media preview">
          <X />
        </Button>
      </header>
      <Read
        source={source}
        fallback={<Skeleton role="status" aria-label="Loading media" className="h-10 w-full" />}
        failure={() => null}
      >
        {(url) => (
          <Player src={url} controls autoPlay playsInline onError={() => setUnsupported(true)} />
        )}
      </Read>
      {(error || unsupported) && (
        <Alert variant="destructive">
          <AlertDescription>
            {error || "This player cannot decode the attachment."}
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
