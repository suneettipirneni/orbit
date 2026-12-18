import { defaultTone as itemColor } from "@orbit/contracts";
export { itemColor };

export function fieldColor(name: string) {
  switch (name.toLowerCase()) {
    case "front":
      return "indigo";
    case "back":
      return "teal";
    default:
      return itemColor(name);
  }
}
