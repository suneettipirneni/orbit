import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@orbit/ui/components/ui/collapsible";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import type { CardInfo } from "@orbit/contracts";
import { Play } from "lucide-react";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { AttachmentPlayer } from "../note-editor/attachment-player";

const imageFor = (name: string, signal?: AbortSignal) => request("noteImage", { name }, signal);
function SideImage({ name }: { name: string }) {
  const { fields, error } = useBrowserDetails(imageFor, name, 0);
  return fields?.url ? (
    <img className="side-image" alt={name} src={fields.url} />
  ) : (
    <small>
      {name}
      {error && " · Preview unavailable"}
    </small>
  );
}
export function SideMedia({ media }: { media: CardInfo["answerMedia"] }) {
  const [playing, setPlaying] = useState<string>();
  if (!media.length) return null;
  const files = media.filter((m) => m.kind !== "image");
  return (
    <div className="side-media">
      {media
        .filter((m) => m.kind === "image")
        .map((m, i) => (
          <SideImage key={i} name={m.name} />
        ))}
      {files.length > 0 && (
        <Collapsible
          onOpenChange={(open) => {
            if (!open) setPlaying(undefined);
          }}
        >
          <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
            {files.length} {files.length === 1 ? "attachment" : "attachments"}
          </CollapsibleTrigger>
          <CollapsibleContent className="grid justify-items-start gap-1">
            {files.map((m, i) =>
              m.kind === "av" ? (
                <Button variant="ghost" type="button" key={i} onClick={() => setPlaying(m.name)}>
                  <Play />
                  {m.name}
                </Button>
              ) : (
                <small key={i}>{m.name}</small>
              ),
            )}
            {playing && (
              <AttachmentPlayer key={playing} name={playing} close={() => setPlaying(undefined)} />
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
