import type { ReactNode } from "react";
import { Empty, EmptyTitle, EmptyHeader, EmptyContent } from "./ui/empty";

export function ResultMessage({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle role="status">{children}</EmptyTitle>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
