const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const number = (value: number) => numbers.format(value);
export const percent = (value: number) => number(value * 100) + "%";
export const seconds = (value: number) => number(value) + " s";

export function interval(value: number) {
  if (!value) return "—";
  if (value < 60) return seconds(value);
  if (value < 3600) return number(value / 60) + " min";
  if (value < 86400) return number(value / 3600) + " h";
  const days = value / 86400;
  return number(days) + (days === 1 ? " day" : " days");
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
export const date = (timestamp: number) => dateFormat.format(timestamp * 1000);
export const time = (timestamp: number) => timeFormat.format(timestamp * 1000);
