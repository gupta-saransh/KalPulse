import type { StreakDay, StreakResult } from "../../shared/calc/streak.js";
import { plural, weekLetter } from "../lib/format.js";
import { How } from "./How.js";

const WORDS: Record<StreakDay, string> = {
  logged: "logged", rest: "rest day", open: "open", ahead: "ahead", before: "before you started",
};

function headline(s: StreakResult): string {
  if (s.current === 0) return s.best > 0 ? "A new run starts today" : "Day one starts here";
  return `${s.current} day run`;
}

/** Lights come on for logging, never for eating less. */
export function RunStrip({ streak }: { streak: StreakResult }) {
  const isBest = streak.current > 1 && streak.current === streak.best;
  return (
    <section className="pad pt-6" aria-label="Your run">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="h2">{headline(streak)}</h2>
        <p className="text-[14px] text-dim num">{isBest ? "Your longest yet" : streak.best > 0 ? `Best ${plural(streak.best, "day")}` : ""}</p>
      </div>
      <ol className="grid grid-cols-7 gap-1.5 mt-3 p-0 list-none">
        {streak.week.map((d) => (
          <li key={d.date} aria-label={`${d.date}, ${WORDS[d.state]}`} className="text-center">
            <span className="block h-[7px] rounded-full" style={
              d.state === "logged" ? { background: "var(--lime)", boxShadow: "0 0 12px color-mix(in srgb, var(--lime) 55%, transparent)" }
                : d.state === "rest" ? { background: "repeating-linear-gradient(90deg, var(--lime) 0 4px, transparent 4px 8px)" }
                  : { background: "var(--line)" }} />
            <span className="block text-[12px] mt-1.5 text-dim font-semibold" aria-hidden="true">{weekLetter(d.date)}</span>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between">
        <p className="text-[14px] text-dim">{plural(streak.restDaysLeft, "rest day")} left this week</p>
        <How about="run" label="How runs work" />
      </div>
    </section>
  );
}
