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
  label: string;
  icon: ReactNode;
  iconOnly?: boolean;
  disabled?: boolean;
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
export function ActionItem({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <DropdownMenuItem onClick={onClick}>{children}</DropdownMenuItem>;
}
export function ActionCheckbox({
  children,
  checked,
  onChange,
}: {
  children: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <DropdownMenuCheckboxItem checked={checked} closeOnClick={false} onCheckedChange={onChange}>
      {children}
    </DropdownMenuCheckboxItem>
  );
}
