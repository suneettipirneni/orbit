import { CircleCheck } from "lucide-react";
import { ResultMessage } from "@orbit/ui/components/result-message";
import type { ReactNode } from "react";

export function CheckPassed({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <ResultMessage
      icon={<CircleCheck aria-hidden="true" className="size-6 text-(--phase-review)" />}
      action={action}
    >
      {children}
    </ResultMessage>
  );
}
