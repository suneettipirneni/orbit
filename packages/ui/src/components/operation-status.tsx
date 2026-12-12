import { Alert, AlertTitle, AlertDescription } from "./ui/alert";
import { Spinner } from "./ui/spinner";

/** An indeterminate operation: never implies a percentage the backend cannot report. */
export function OperationStatus({ title, description }: { title: string; description: string }) {
  return (
    <Alert role="status" aria-live="polite">
      <Spinner aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  );
}
