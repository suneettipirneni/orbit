import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import type { Commands } from "@orbit/contracts";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@orbit/ui/components/ui/combobox";
import { request } from "../../../lib/api";

type FilterField = Commands["browserFilterValues"]["input"]["field"];
const labels = { deck: "deck", tag: "tag", note: "note type", card: "card type" } satisfies Record<
  FilterField,
  string
>;
const loadNames = (field: FilterField, signal?: AbortSignal) =>
  request("browserFilterValues", { field }, signal);

interface CollectionFilterValueProps {
  /** Field to display or modify. */
  field: FilterField;
  /** Render in the surrounding flow. */
  inline: boolean;
  /** Current value presented by the control. */
  value: string;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
}

export function CollectionFilterValue({
  field,
  inline,
  value,
  change,
}: CollectionFilterValueProps) {
  const { source, data: names } = useAsyncRead(loadNames, field, undefined);
  const options = (
    <>
      <ComboboxEmpty className={inline ? "flex justify-start px-2 empty:sr-only" : undefined}>
        <Read
          key={field}
          source={source}
          fallback={
            <Skeleton role="status" aria-label="Loading suggestions" className="h-3 w-20" />
          }
          failure={() => "Could not load suggestions"}
        >
          {() => `No matching ${labels[field]}s`}
        </Read>
      </ComboboxEmpty>
      <ComboboxList className={inline ? "max-h-36 p-0" : undefined}>
        {(name: string) => (
          <ComboboxItem key={name} value={name}>
            <span className="truncate" title={name}>
              {name}
            </span>
          </ComboboxItem>
        )}
      </ComboboxList>
    </>
  );
  return (
    <Combobox
      items={names ?? []}
      inline={inline}
      limit={50}
      inputValue={value}
      value={names?.includes(value) ? value : null}
      onInputValueChange={(next, event) => {
        if (event.reason === "input-change") change(next);
      }}
      onValueChange={(name) => {
        if (name !== null) change(name);
      }}
      openOnInputClick
    >
      <ComboboxInput
        aria-label="Value"
        placeholder={`Find a ${labels[field]}`}
        showTrigger={!inline}
        required
        pattern=".*\S.*"
      />
      {inline ? options : <ComboboxContent>{options}</ComboboxContent>}
    </Combobox>
  );
}
