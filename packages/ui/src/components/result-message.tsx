import type { ReactNode } from "react";
import {
  Empty,
  EmptyTitle,
  EmptyHeader,
  EmptyContent,
  EmptyDescription,
  EmptyMedia,
} from "./ui/empty";

export function ResultMessage({
  children,
  action,
  description,
  icon,
}: {
  children: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
}) {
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
