import { REST_DAYS_PER_WEEK } from "./constants.js";
import { addDays, dateRange, weekStart, type LocalDate } from "../dates.js";

export type StreakDay = "logged" | "rest" | "open" | "ahead" | "before";

export interface StreakResult {
  current: number;
  best: number;
  restDaysLeft: number;
  /** Monday to Sunday of the current week. */
  week: { date: LocalDate; state: StreakDay }[];
}

/**
 * A run counts days with food logged. It never looks at how much was eaten.
 * Up to two missed days a week are rest days: they keep the run going without
 * adding to it. Today stays open until it is over.
 */
export function streak(loggedDates: Iterable<LocalDate>, today: LocalDate): StreakResult {
  const logged = new Set([...loggedDates].filter((d) => d <= today));
  const first = [...logged].sort()[0];
  const states = new Map<LocalDate, StreakDay>();
  let run = 0;
  let best = 0;
  let restUsed = 0;
  let week = "";

  if (first) {
    for (const date of dateRange(first, today)) {
      const start = weekStart(date);
      if (start !== week) {
        week = start;
        restUsed = 0;
      }
      if (logged.has(date)) {
        run += 1;
        best = Math.max(best, run);
        states.set(date, "logged");
      } else if (date === today) {
        states.set(date, "open");
      } else if (restUsed < REST_DAYS_PER_WEEK) {
        restUsed += 1;
        states.set(date, "rest");
      } else {
        run = 0;
        states.set(date, "open");
      }
    }
  }

  const monday = weekStart(today);
  return {
    current: run,
    best,
    restDaysLeft: REST_DAYS_PER_WEEK - (first ? restUsed : 0),
    week: dateRange(monday, addDays(monday, 6)).map((date) => ({
      date,
      state: date > today ? "ahead" : (states.get(date) ?? (date === today ? "open" : "before")),
    })),
  };
}
