import type { MealDto, MealType } from "../../shared/api.js";
import { daysBetween, localTimeOf } from "../../shared/dates.js";

export const whole = (n: number) => Math.round(n).toLocaleString("en-IN");
export const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-IN", { maximumFractionDigits: 1 });
export const kg = (n: number) => n.toFixed(1);
export const plural = (n: number, word: string) => `${whole(n)} ${word}${n === 1 ? "" : "s"}`;

const asDate = (date: string) => new Date(`${date}T12:00:00Z`);
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(asDate(date));

export const shortDate = (date: string) => format(date, { day: "numeric", month: "short" });
export const longDate = (date: string) => format(date, { weekday: "long", day: "numeric", month: "long" });
export const weekday = (date: string) => format(date, { weekday: "short" });
export const weekLetter = (date: string) => format(date, { weekday: "narrow" });

export function dayName(date: string, today: string): string {
  const ago = daysBetween(date, today);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return format(date, { weekday: "short", day: "numeric", month: "short" });
}

export function clock(time: string): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};
export const mealTimes: Record<MealType, string> = { breakfast: "08:30", lunch: "13:00", snack: "17:00", dinner: "20:30" };

export function mealTypeNow(timeZone: string): MealType {
  const time = localTimeOf(new Date(), timeZone);
  if (time >= "04:00" && time < "11:00") return "breakfast";
  if (time >= "11:00" && time < "16:00") return "lunch";
  if (time >= "16:00" && time < "18:30") return "snack";
  return "dinner";
}

export const mealTitle = (meal: Pick<MealDto, "items" | "description">) =>
  meal.items.map((i) => i.name).join(", ") || meal.description || "Photo";
