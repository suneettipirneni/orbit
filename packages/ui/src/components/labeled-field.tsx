import { useId, type ReactNode } from "react";

import { Field, FieldLabel } from "./ui/field";

interface LabeledFieldProps {
  /** Human-readable text identifying this control. */
  label: ReactNode;
  /** Axis along which items are arranged. */
  orientation?: "vertical" | "horizontal";
  /** Renders the child content using the supplied arguments. */
  children: (id: string) => ReactNode;
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
}

export function LabeledField({ label, orientation, children, className }: LabeledFieldProps) {
  const id = useId();
  return (
    <Field className={className} orientation={orientation}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children(id)}
    </Field>
  );
}
