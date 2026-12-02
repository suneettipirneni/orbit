import { SelectField } from "./select-field";
import { ViewSwitch } from "./view-switch";

interface CatalogFilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function CatalogFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly CatalogFilterOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <>
      <ViewSwitch
        label={label}
        className="max-w-full flex-wrap @max-[400px]:hidden"
        value={value}
        onChange={onChange}
        options={options.map((option) => ({
          value: option.value,
          name:
            option.count === undefined
              ? option.label
              : option.label + " " + option.count.toLocaleString(),
          label: (
            <>
              {option.label}
              {option.count !== undefined && (
                <span className="text-caption font-normal text-muted-foreground tabular-nums">
                  {option.count.toLocaleString()}
                </span>
              )}
            </>
          ),
        }))}
      />
      <SelectField
        className="hidden @max-[400px]:inline-flex"
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next);
          if (option) onChange(option.value);
        }}
        items={options.map((option) => ({
          value: option.value,
          label:
            option.count === undefined
              ? option.label
              : option.label + " · " + option.count.toLocaleString(),
        }))}
      />
    </>
  );
}
