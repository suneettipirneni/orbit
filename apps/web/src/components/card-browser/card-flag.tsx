import { Flag, FlagOff } from "lucide-react";

const colors = ["", "#cb3f45", "#bd651e", "#31834b", "#277bc0", "#c24488", "#128482", "#8056ae"];
const names = ["Remove flag", "Red", "Orange", "Green", "Blue", "Pink", "Turquoise", "Purple"];

export function flagIndex(name: string) {
  return Math.max(0, names.indexOf(name));
}
export function flagName(index: number, labels: Record<string, string>) {
  return labels[index] || names[index];
}
interface CardFlagProps {
  /** Zero-based position in the containing list. */
  index: number;
  /** Human-readable text identifying this control. */
  label?: string;
}

export function CardFlag({ index, label }: CardFlagProps) {
  if (!index) return <FlagOff aria-hidden="true" />;
  return (
    <Flag
      aria-hidden={!label}
      role={label ? "img" : undefined}
      aria-label={label}
      fill="currentColor"
      style={{ color: colors[index] }}
      className="inline-block size-[13px] shrink-0 align-middle"
    />
  );
}
