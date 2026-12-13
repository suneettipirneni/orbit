import type { ReactElement } from "react";
import { useValueAction, type ValueAction } from "@orbit/react-hooks";

// Keep the ordinary checkbox, switch and toggle paths free of per-row Action state.
export function BooleanAction({
  value,
  action,
  children,
}: {
  value: boolean;
  action: ValueAction<boolean>;
  children: (value: boolean, change: (next: boolean) => void, pending: boolean) => ReactElement;
}) {
  const { displayed, change, pending } = useValueAction(value, action);
  return children(displayed, change, pending);
}
