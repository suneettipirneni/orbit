import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Code2 } from "lucide-react";
import { lazy, Suspense, useRef } from "react";
import type { Editor } from "@tiptap/core";
import { SelectField } from "@orbit/ui/components/select-field";
const SourceCode = lazy(() => import("../source-code/source-code"));
export type SourceTab = "front" | "back" | "css";
export const names = { front: "Front template", back: "Back template", css: "Styling" };

interface SourceEditorProps {
  /** Currently selected tab. */
  tab: SourceTab;
  /** Current value presented by the control. */
  value: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Reports the edited value to the owner. */
  change: (v: string) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function SourceEditor({ tab, value, fields, change, disabled }: SourceEditorProps) {
  const editor = useRef<Editor | null>(null);
  return (
    <section className="source-panel" aria-label={names[tab]}>
      <header>
        <div className="flex min-w-0 items-center gap-2 text-control">
          <Code2 className="size-4 text-muted-foreground" />
          <h3>{names[tab]}</h3>
          <span className="ml-2 text-caption text-muted-foreground">
            {tab === "css" ? "CSS" : "HTML"}
          </span>
        </div>
        {tab !== "css" && (
          <SelectField
            aria-label="Insert field"
            value=""
            onValueChange={(selectionValue) => {
              const label = selectionValue;
              if (label)
                editor.current
                  ?.chain()
                  .focus()
                  .insertContent({
                    type: "ankiToken",
                    attrs: { raw: "{{" + label + "}}", label, prefix: "" },
                  })
                  .run();
            }}
            items={[
              { label: "Insert field…", value: "" },
              ...(fields.map((f) => ({ label: f, value: f })) ?? []),
            ]}
          />
        )}
      </header>
      <Suspense
        fallback={<Skeleton role="status" aria-label="Opening source" className="h-36 w-full" />}
      >
        <SourceCode
          embedded
          kind={tab === "css" ? "css" : "template"}
          disabled={disabled}
          label={names[tab] + " source"}
          value={value}
          fields={fields}
          change={change}
          ready={(instance) => {
            editor.current = instance;
          }}
        />
      </Suspense>
    </section>
  );
}
