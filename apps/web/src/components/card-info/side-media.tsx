import { useAsyncRead } from "@orbit/react-hooks";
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
import { AttachmentPlayer } from "../note-editor/attachment-player";

const imageFor = (name: string, signal?: AbortSignal) => request("noteImage", { name }, signal);
interface SideImageProps {
  /** File name within the selected source. */
  name: string;
}

export function SideImage({ name }: SideImageProps) {
  const { data: fields, error } = useAsyncRead(imageFor, name, 0);
  return fields?.url ? (
    <img className="side-image" alt={name} src={fields.url} />
  ) : (
    <small>
      {name}
      {error && " · Preview unavailable"}
    </small>
  );
}
interface SideMediaProps {
  /** Media resources associated with the collection. */
  media: CardInfo["answerMedia"];
}

export function SideMedia({ media }: SideMediaProps) {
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
