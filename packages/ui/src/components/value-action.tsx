import type { AriaAttributes, ReactElement } from "react";
import { useValueAction, type ValueAction } from "@orbit/react-hooks";

// Action-controlled values exclude the primitive's competing change handler and default.
export type BooleanActionProps<Props, Key extends "checked" | "pressed" = "checked"> =
  | (Props & { changeAction?: never })
  | (Omit<Props, Key | `on${Capitalize<Key>}Change` | `default${Capitalize<Key>}`> &
      Record<Key, boolean> & { changeAction: ValueAction<boolean> });

type PendingAttributes = Pick<AriaAttributes, "aria-busy"> & { "data-pending"?: true };

// Keep the ordinary checkbox, switch and toggle paths free of per-row Action state.
interface BooleanActionViewProps {
  /** Current value presented by the control. */
  value: boolean;
  /** Performs the operation when the control is activated. */
  action: ValueAction<boolean>;
  /** Operation currently in progress. */
  busy?: AriaAttributes["aria-busy"];
  /** Renders the child content using the supplied arguments. */
  children: (
    value: boolean,
    change: (next: boolean) => void,
    attributes: PendingAttributes,
  ) => ReactElement;
}
export function BooleanAction({ value, action, busy, children }: BooleanActionViewProps) {
  const { displayed, change, pending } = useValueAction(value, action);
  return children(displayed, change, {
    "aria-busy": pending || busy,
    "data-pending": pending || undefined,
  });
}
