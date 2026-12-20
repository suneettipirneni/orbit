import type { ReactNode } from "react";
import { Grid2X2, List, Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { ViewSwitch } from "./view-switch";

interface CatalogToolbarProps {
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
  /** CSS classes for the search control. */
  searchClassName?: string;
  /** Accessible label for the search field. */
  searchLabel: string;
  /** Hint shown while the input is empty. */
  placeholder: string;
  /** Search expression used to select matching records. */
  query: string;
  /** Applies the submitted search expression. */
  onSearch: (query: string) => void;
  /** Conditions applied to the visible results. */
  filters: ReactNode;
  /** Ordering applied to the result set. */
  sort: ReactNode;
  /** Ordered entries to display. */
  list: boolean;
  /** Handles the view change event. */
  onViewChange: (list: boolean) => void;
}

export function CatalogToolbar(props: CatalogToolbarProps) {
  return (
    <div
      className={`mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-3 ${props.className ?? ""}`}
    >
      <InputGroup className={`w-52 @max-[520px]:w-full ${props.searchClassName ?? ""}`}>
        <InputGroupInput
          type="search"
          aria-label={props.searchLabel}
          placeholder={props.placeholder}
          value={props.query}
          onChange={(event) => props.onSearch(event.target.value)}
        />
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
      </InputGroup>
      {props.filters}
      <div className="ml-auto flex items-center gap-2">
        {props.sort}
        <ViewSwitch
          size="lg"
          label="Display"
          value={props.list}
          onChange={props.onViewChange}
          options={[
            { value: false, label: <Grid2X2 />, name: "Grid view" },
            { value: true, label: <List />, name: "List view" },
          ]}
        />
      </div>
    </div>
  );
}
