import type { ReactNode } from "react";

interface ReadingCardProps {
  /** Heading shown to the user. */
  title: ReactNode;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function ReadingCard({ title, children }: ReadingCardProps) {
  return (
    <div className="reading-card min-w-0 rounded-sheet border border-line bg-surface p-4 shadow-sheet">
      {title}
      {children}
    </div>
  );
}
