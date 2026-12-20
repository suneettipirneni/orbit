import type { ReactNode } from "react";

interface MetricGroupProps {
  /** Measurements included in the report. */
  metrics: readonly (readonly [string, ReactNode])[];
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
}

export function MetricGroup({ metrics, className }: MetricGroupProps) {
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
