import { Link, useNavigate } from "react-router";
import { weekStart } from "../../shared/dates.js";
import { CheckIcon } from "../components/Icons.js";
import { Field, Header, Loading, Problem } from "../components/ui.js";
import { dayName, shortDate, whole } from "../lib/format.js";
import { useAnalytics } from "../lib/queries.js";

export function History() {
  const query = useAnalytics(90);
  const navigate = useNavigate();
  const data = query.data;
  if (query.isError && !data) return <><Header title="History" /><Problem error={query.error} retry={() => void query.refetch()} /></>;
  if (!data) return <><Header title="History" /><Loading rows={7} /></>;

  const target = data.target.targetKcal;
  const first = data.days.findIndex((d) => d.kcal !== null || d.steps !== null);
  // At least two weeks, so earlier days can still be filled in.
  const shown = data.days.slice(first < 0 ? -14 : Math.min(first, data.days.length - 14)).reverse();
  const top = Math.max(target, ...shown.map((d) => d.kcal ?? 0));
  const weeks = [...Map.groupBy(shown, (d) => weekStart(d.date))];
  return (
    <main className="pb-[calc(var(--tabs)+24px)]">
      <Header title="History"><p className="text-board-dim mt-1">Tap a day to see it or change it.</p></Header>
      <div className="pad pt-5">
        <Field label="Jump to a day"><input className="input" type="date" max={data.to} onChange={(e) => e.target.value && e.target.value <= data.to && navigate(`/day/${e.target.value}`)} /></Field>
      </div>
      {weeks.map(([start, days]) => {
        const week = data.weeks.find((w) => w.weekStart === start);
        return (
          <section key={start} className="pad pt-7">
            <div className="flex items-baseline justify-between">
              <h2 className="h2">Week of {shortDate(start)}</h2>
              {week?.averageKcal != null && <p className="text-[14px] text-dim num">{whole(week.averageKcal)} a day</p>}
            </div>
            <div className="rows mt-1">
              {days.map((d) => (
                <Link key={d.date} to={`/day/${d.date}`} className="row !min-h-[52px] !py-2 no-underline text-ink">
                  <span className="w-[92px] shrink-0 font-semibold text-[15px]">{dayName(d.date, data.to)}</span>
                  <span className="flex-1 h-[7px] rounded-full bg-line relative" aria-hidden="true">
                    {d.kcal !== null && <span className="absolute inset-y-0 left-0 rounded-full bg-lime" style={{ width: `${(d.kcal / top) * 100}%` }} />}
                    <span className="absolute -inset-y-1 w-[2px] bg-dim" style={{ left: `calc(${(target / top) * 100}% - 2px)` }} />
                  </span>
                  <span className="sign num text-[21px] w-[52px] text-right">{d.kcal === null ? <span className="text-faint text-[15px] font-sans font-medium">Empty</span> : whole(d.kcal)}</span>
                  <span className="w-4 text-lime-text" aria-label={d.isComplete ? "Complete" : undefined}>{d.isComplete && <CheckIcon size={16} />}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </main>
  );
}
