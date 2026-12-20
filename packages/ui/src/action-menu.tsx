import type { ReactNode } from "react";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";

interface Props {
  /** Human-readable text identifying this control. */
  label: string;
  /** Symbol displayed alongside the label. */
  icon: ReactNode;
  /** Hide the visible label while retaining the accessible name. */
  iconOnly?: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled?: boolean;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function ActionMenu({ label, icon, iconOnly, disabled, children }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        title={label}
        disabled={disabled}
        render={<Button variant="outline" />}
      >
        {icon}
        {!iconOnly && <span data-slot="action-menu-label">{label}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label} align="start" className="min-w-48">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
interface ActionItemProps {
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Handles activation of the control. */
  onClick: () => void;
}

export function ActionItem({ children, onClick }: ActionItemProps) {
  return <DropdownMenuItem onClick={onClick}>{children}</DropdownMenuItem>;
}
interface ActionCheckboxProps {
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Whether the control is currently checked. */
  checked: boolean;
  /** Reports the edited value to the owner. */
  onChange: (checked: boolean) => void;
}

export function ActionCheckbox({ children, checked, onChange }: ActionCheckboxProps) {
  return (
    <DropdownMenuCheckboxItem checked={checked} closeOnClick={false} onCheckedChange={onChange}>
      {children}
    </DropdownMenuCheckboxItem>
  );
}
