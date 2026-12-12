import type { ReactNode } from "react";

export function ReadingCard({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="reading-card min-w-0 rounded-sheet border border-line bg-surface p-4 shadow-sheet">
      {title}
      {children}
    </div>
  );
}
