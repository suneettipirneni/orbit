import { AudioLines, File, FileImage, Film, PenTool } from "lucide-react";
import type { MediaFile } from "@orbit/contracts";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";

export const mediaIcons = {
  Audio: AudioLines,
  Video: Film,
  Image: FileImage,
  SVG: PenTool,
  Other: File,
};
type ArtProps = { file: MediaFile; profile: string; detailed?: boolean };
function FilePreview({ file, profile, detailed }: ArtProps) {
  const { fields } = useBrowserDetails(
    (name: string) => request("mediaThumbnail", { profile, name }),
    file.name,
    file.modified,
  );
  const Icon = mediaIcons[file.kind];
  if (fields?.waveform) {
    const seconds = Math.ceil(fields.seconds ?? 0);
    return (
      <>
        <span className="media-wave" aria-hidden="true">
          {fields.waveform.map((value, i) => (
            <i key={i} style={{ height: Math.max(3, value) + "%" }} />
          ))}
        </span>
        <small className="media-duration">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </small>
      </>
    );
  }
  if (fields?.excerpt) return <span className="media-excerpt">{fields.excerpt}</span>;
  return fields?.url ? (
    <>
      <img src={fields.url} alt="" />
      {detailed && fields.width && (
        <small className="media-dimensions">
          {fields.width} × {fields.height} px
        </small>
      )}
    </>
  ) : (
    <Icon aria-hidden="true" />
  );
}
export function MediaArt({ file, profile, detailed }: ArtProps) {
  const Icon = mediaIcons[file.kind];
  return (
    <span className="media-art" data-kind={file.kind}>
      {file.kind === "Image" || file.kind === "SVG" || /\.(wav|txt)$/i.test(file.name) ? (
        <FilePreview detailed={detailed} key={file.version} file={file} profile={profile} />
      ) : (
        <Icon aria-hidden="true" />
      )}
    </span>
  );
}
