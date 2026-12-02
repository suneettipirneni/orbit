import type { ReactNode } from "react";
import { Grid2X2, List, Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { ViewSwitch } from "./view-switch";

interface CatalogToolbarProps {
  className?: string;
  searchClassName?: string;
  searchLabel: string;
  placeholder: string;
  query: string;
  onSearch: (query: string) => void;
  filters: ReactNode;
  sort: ReactNode;
  list: boolean;
  onViewChange: (list: boolean) => void;
}

export function CatalogToolbar(props: CatalogToolbarProps) {
  return (
    <div
      className={`mb-2 flex flex-wrap items-center gap-1.5 border-b border-line pb-2 ${props.className ?? ""}`}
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
      <div className="ml-auto flex items-center gap-1.5">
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
