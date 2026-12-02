import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { attachment } from "../../lib/api";
import { isVideo } from "./sound-tags";

function useAttachmentUrl(name: string) {
  const [result, setResult] = useState<{ url?: string; error?: string }>({});
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const controller = new AbortController();
    attachment(name, undefined, controller.signal)
      .then((r) => r.blob())
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob);
          setResult({ url });
        }
      })
      .catch((error: Error) => {
        if (active) setResult({ error: error.message });
      });
    return () => {
      active = false;
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [name]);
  return result;
}

export function AttachmentPlayer({ name, close }: { name: string; close: () => void }) {
  const { url, error } = useAttachmentUrl(name);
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
      {url && (
        <Player src={url} controls autoPlay playsInline onError={() => setUnsupported(true)} />
      )}
      {error || unsupported ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error || "This player cannot decode the attachment."}
          </AlertDescription>
        </Alert>
      ) : (
        !url && <small role="status">Loading media…</small>
      )}
    </section>
  );
}
