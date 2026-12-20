import { useAsyncRead } from "@orbit/react-hooks";
import type { CatalogTemplate } from "@orbit/contracts";
import { request } from "../../lib/api";
interface SampleImageProps {
  /** File name within the selected source. */
  name: string;
  /** Profile that owns this collection or request. */
  profile?: string;
}

export function SampleImage({ name, profile }: SampleImageProps) {
  const { data: fields } = useAsyncRead(
    (name: string) =>
      profile ? request("mediaThumbnail", { profile, name }) : request("noteImage", { name }),
    name,
    0,
  );
  return fields?.url ? <img src={fields.url} alt={name} /> : <span>{name}</span>;
}
interface ExampleProps {
  /** Card template used for rendering. */
  template: CatalogTemplate;
  /** Profile that owns this collection or request. */
  profile?: string;
  /** Restrict the preview to the question. */
  frontOnly?: boolean;
}

export function Example({ template, profile, frontOnly }: ExampleProps) {
  const sides: ("front" | "back")[] = frontOnly ? ["front"] : ["front", "back"];
  return (
    <span className="type-example" data-source={!template.sample || undefined}>
      {sides.map((side) => {
        const image = side === "front" ? template.frontImage : template.backImage;
        return (
          <span key={side}>
            <small>
              {side === "front" ? "Front" : "Back"}
              {!template.sample && " format"}
            </small>
            {image && <SampleImage profile={profile} name={image} />}
            {(template[side] || !image) && <span>{template[side] || "Empty"}</span>}
          </span>
        );
      })}
    </span>
  );
}
