import type { ReactNode } from "react";

interface ReadingCardProps {
  /** Heading shown to the user. */
  title: ReactNode;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function ReadingCard({ title, children }: ReadingCardProps) {
  return (
    <div className="reading-card min-w-0 rounded-panel bg-raised p-4 shadow-surface">
      {title}
      {children}
    </div>
  );
}
