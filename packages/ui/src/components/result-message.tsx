import type { ReactNode } from "react";
import {
  Empty,
  EmptyTitle,
  EmptyHeader,
  EmptyContent,
  EmptyDescription,
  EmptyMedia,
} from "./ui/empty";

interface ResultMessageProps {
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Primary action offered to the user. */
  action?: ReactNode;
  /** Supporting text that explains the choice. */
  description?: ReactNode;
  /** Symbol displayed alongside the label. */
  icon?: ReactNode;
}

export function ResultMessage({ children, action, description, icon }: ResultMessageProps) {
  return (
    <Empty>
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
        <EmptyTitle role="status">{children}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
