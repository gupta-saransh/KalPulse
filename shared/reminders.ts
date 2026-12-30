import { MEAL_TIMES, MEAL_TYPES, type MealType } from "./api.js";

/** GitHub's schedule can run late. After this long the reminder is skipped. */
export const REMINDER_WINDOW_MINUTES = 90;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The meal whose reminder is due at this local time, if any. */
export function reminderDue(localTime: string): MealType | null {
  const now = minutes(localTime);
  return (
    MEAL_TYPES.find((type) => {
      const late = now - minutes(MEAL_TIMES[type]);
      return late >= 0 && late < REMINDER_WINDOW_MINUTES;
    }) ?? null
  );
}

export const REMINDER_TEXT: Record<MealType, { title: string; body: string }> = {
  breakfast: { title: "Breakfast. First beat of the day.", body: "One photo and it's logged." },
  lunch: { title: "Lunch. Keep the tempo.", body: "Snap the plate before you start." },
  snack: { title: "Snack time?", body: "Had something? It takes a few seconds to log." },
  dinner: { title: "Dinner. Close out the day.", body: "Log it and today's pulse is complete." },
};
