interface CheckSummaryProps {
  /** Supporting text that explains the choice. */
  description: string;
  /** Number of items checked. */
  checked?: number;
}

export function CheckSummary({ description, checked }: CheckSummaryProps) {
  return (
    <div>
      <p className="text-body">{description}</p>
      {checked !== undefined && (
        <p className="text-caption text-muted-foreground">
          Last checked{" "}
          <time dateTime={new Date(checked).toISOString()}>
            {new Date(checked).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </p>
      )}
    </div>
  );
}
