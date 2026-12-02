import { useId, type ReactNode } from "react";

import { Field, FieldLabel } from "./ui/field";

export function LabeledField({
  label,
  orientation,
  children,
  className,
}: {
  label: ReactNode;
  orientation?: "vertical" | "horizontal";
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <Field className={className} orientation={orientation}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children(id)}
    </Field>
  );
}
