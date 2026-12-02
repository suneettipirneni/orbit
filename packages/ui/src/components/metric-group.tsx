import type { ReactNode } from "react";

export function MetricGroup({
  metrics,
  className,
}: {
  metrics: readonly (readonly [string, ReactNode])[];
  className?: string;
}) {
  return (
    <dl data-slot="metric-group" className={className}>
      {metrics.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
