import { withCleanup } from "@orbit/react-hooks";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { useRef } from "react";
import { FileAudio2, FileVideo, ImagePlus } from "lucide-react";
import { uploadImage } from "./field-images";
import { uploadSound } from "./upload-sound";
import { RecordingControl } from "./recording-control";

export interface InsertionTools {
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Saves the current selection for later insertion. */
  remember: () => boolean;
  /** Inserts HTML at the saved selection. */
  insert: (html: string) => void;
  /** Reports whether an operation is in progress. */
  busy: (busy: boolean) => void;
  /** Reports an error to the surrounding view. */
  report: (message: string) => void;
}
const choices = [
  {
    label: "Attach image",
    Icon: ImagePlus,
    accept: "image/png,image/jpeg,image/gif,image/webp",
    image: true,
  },
  {
    label: "Attach audio",
    Icon: FileAudio2,
    accept: ".mp3,.wav,.ogg,.oga,.opus,.flac,.m4a,.aac,.weba",
    image: false,
  },
  {
    label: "Attach video",
    Icon: FileVideo,
    accept: ".mp4,.m4v,.mov,.webm,.ogv,.mkv,.avi",
    image: false,
  },
];
interface FileToolProps extends InsertionTools {
  /** Selected resolution or action. */
  choice: (typeof choices)[number];
}

export function FileTool({ choice, disabled, remember, insert, busy, report }: FileToolProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        title={choice.label}
        aria-label={choice.label}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (remember()) input.current?.click();
        }}
      >
        <choice.Icon />
      </Button>
      <Input
        type="file"
        ref={input}
        hidden
        accept={choice.accept}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          busy(true);
          report("");
          await withCleanup(
            async () => {
              try {
                const html = choice.image
                  ? (await uploadImage(file)).outerHTML
                  : await uploadSound(file);
                insert(html);
              } catch (error) {
                report(error instanceof Error ? error.message : "Could not attach the file.");
              }
            },
            () => {
              busy(false);
            },
          );
        }}
      />
    </>
  );
}
export function AttachmentTools(props: InsertionTools) {
  return (
    <ButtonGroup className="tool-group" aria-label="Attachments">
      {choices.map((choice) => (
        <FileTool key={choice.label} choice={choice} {...props} />
      ))}
      <RecordingControl {...props} />
    </ButtonGroup>
  );
}
