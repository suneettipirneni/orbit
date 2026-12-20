import { withCleanup } from "@orbit/react-hooks";
import { useRef } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { uploadImage } from "../field-images";
interface MaskImagePickerProps {
  /** File name within the selected source. */
  name: string | null;
  /** Whether the mask image picker has image. */
  hasImage: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Applies the new image. */
  changeImage: (html: string) => void;
  /** Reports whether image upload is in progress. */
  uploading: (busy: boolean) => void;
  /** Reports an error to the surrounding view. */
  report: (message: string) => void;
}

export function MaskImagePicker({
  name,
  hasImage,
  disabled,
  changeImage,
  uploading,
  report,
}: MaskImagePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <header className="flex flex-wrap items-center gap-2">
      <h3 className="text-section">Image masks</h3>
      <span className="min-w-0 flex-1 truncate text-control text-muted-foreground">{name}</span>
      <Button
        data-mask-initial=""
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <ImagePlus />
        {hasImage ? "Change image" : "Choose image"}
      </Button>
      <Input
        type="file"
        hidden
        ref={input}
        aria-label="Image for masks"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          uploading(true);
          report("");
          await withCleanup(
            async () => {
              try {
                const uploaded = await uploadImage(file);
                const clean = document.createElement("img");
                clean.setAttribute("src", uploaded.dataset.ankiSource!);
                changeImage(clean.outerHTML);
              } catch (e) {
                report(e instanceof Error ? e.message : "Could not attach this image.");
              }
            },
            () => {
              uploading(false);
            },
          );
        }}
      />
    </header>
  );
}
