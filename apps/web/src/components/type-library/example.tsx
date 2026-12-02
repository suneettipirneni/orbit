import type { CatalogTemplate } from "@orbit/contracts";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
function SampleImage({ name, profile }: { name: string; profile?: string }) {
  const { fields } = useBrowserDetails(
    (name: string) =>
      profile ? request("mediaThumbnail", { profile, name }) : request("noteImage", { name }),
    name,
    0,
  );
  return fields?.url ? <img src={fields.url} alt={name} /> : <span>{name}</span>;
}
export function Example({
  template,
  profile,
  frontOnly,
}: {
  template: CatalogTemplate;
  profile?: string;
  frontOnly?: boolean;
}) {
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
