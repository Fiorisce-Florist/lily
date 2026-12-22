import { isDateKey, getJakartaDateKey } from "./pickup-availability";

export type PickupError = "date" | "time" | "past" | "hours" | "minimum";
export function pickupTimeError(date: string, time?: string, now = new Date()): PickupError | null {
  if (!isDateKey(date)) return "date";
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "time";
  if (date < getJakartaDateKey(now)) return "past";
  if (time < "10:00" || time > "20:00") return "hours";
  const pickupAt = new Date(`${date}T${time}:00+07:00`);
  return pickupAt.getTime() < now.getTime() + 3 * 3600000 ? "minimum" : null;
}
