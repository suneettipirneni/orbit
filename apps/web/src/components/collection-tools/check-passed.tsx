import { CircleCheck } from "lucide-react";
import { ResultMessage } from "@orbit/ui/components/result-message";
import type { ReactNode } from "react";

interface CheckPassedProps {
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Primary action offered to the user. */
  action?: ReactNode;
}

export function CheckPassed({ children, action }: CheckPassedProps) {
  return (
    <ResultMessage
      icon={<CircleCheck aria-hidden="true" className="size-6 text-(--phase-review)" />}
      action={action}
    >
      {children}
    </ResultMessage>
  );
}
