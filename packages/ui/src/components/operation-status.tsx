import { Alert, AlertTitle, AlertDescription } from "./ui/alert";
import { Spinner } from "./ui/spinner";

interface OperationStatusProps {
  /** Heading shown to the user. */
  title: string;
  /** Supporting text that explains the choice. */
  description: string;
}

/** An indeterminate operation: never implies a percentage the backend cannot report. */
export function OperationStatus({ title, description }: OperationStatusProps) {
  return (
    <Alert role="status" aria-live="polite">
      <Spinner aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  );
}
