import { useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { AnalyticsDto } from "../../shared/api.js";
import { DayBars, WeightChart } from "../components/charts.js";
import { How } from "../components/How.js";
import { FormError, Header, Loading, Problem, Segments, toast } from "../components/ui.js";
import { api } from "../lib/api.js";
import { shortDate, whole } from "../lib/format.js";
import { useAnalytics, useRefresh } from "../lib/queries.js";

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="pad pt-8"><h2 className="h2 mb-3">{title}</h2>{children}</section>;
}

export default function Progress() {
  const [days, setDays] = useState(30);
  const query = useAnalytics(days);
  const data = query.data;
  if (query.isError && !data) return <><Header title="Progress" /><Problem error={query.error} retry={() => void query.refetch()} /></>;
  if (!data) return <><Header title="Progress" /><Loading rows={6} /></>;
  const hasSteps = data.days.some((d) => d.steps !== null);
  return (
    <main className="pb-[calc(var(--tabs)+24px)]">
      <Header title="Progress">
        <p className="sign text-[52px] mt-5" style={data.verdict.status === "on_track" ? { color: "var(--neon)" } : undefined}>{data.verdict.label}</p>
        <p className="mt-3 text-board-ink">{data.verdict.reason}</p>
        <div className="[&_button]:!text-board-dim"><How about="verdict" /></div>
      </Header>
      <div className="pad pt-2">
        <Segments label="Range" value={days} onChange={setDays} options={[{ value: 30, label: "30 days" }, { value: 90, label: "90 days" }, { value: 365, label: "1 year" }]} />
      </div>
      <Block title="Weight against goal">
        {data.trend.length > 0 ? <WeightChart weighIns={data.weighIns} trend={data.trend} goal={data.goalWeightKg} /> : <p className="text-dim">No weigh-ins in this range.</p>}
        <p className="text-[14px] text-dim">Line: 7 day trend. Dots: single weigh-ins.</p>
      </Block>
      <Block title="Calories against target">
        {data.days.some((d) => d.kcal !== null) ? <DayBars data={data.days.map((d) => ({ date: d.date, value: d.kcal }))} color="var(--lime)" unit="kcal" target={data.target.targetKcal} /> : <p className="text-dim">No meals in this range.</p>}
        <p className="text-[14px] text-dim num">Dashed line: today's target, {whole(data.target.targetKcal)} kcal.</p>
      </Block>
      <Block title="Week by week"><Weeks data={data} /></Block>
      <Block title="Steps">
        {hasSteps ? <DayBars data={data.days.map((d) => ({ date: d.date, value: d.steps }))} color="var(--cool)" unit="steps" height={150} /> : <p className="text-dim">No steps yet. Add them on Today, or set up iPhone sync in Settings.</p>}
      </Block>
      <Maintenance data={data} />
      <Block title="AI accuracy">
        {data.accuracy ? (
          <><p><span className="sign num text-[52px]">{data.accuracy.averageErrorPct}%</span> <span className="text-dim">off on average, over {data.accuracy.meals} meals</span></p>
            <p className="mt-1">{data.accuracy.biasPct === 0 ? "It does not lean either way." : `It tends to guess ${Math.abs(data.accuracy.biasPct)}% too ${data.accuracy.biasPct > 0 ? "high" : "low"}.`}</p></>
        ) : <p className="text-dim">This fills in once you save meals the AI estimated.</p>}
        <How about="accuracy" />
      </Block>
    </main>
  );
}

function Weeks({ data }: { data: AnalyticsDto }) {
  const weeks = data.weeks.filter((w) => w.daysLogged || w.workouts || w.averageSteps).reverse().slice(0, 12);
  if (weeks.length === 0) return <p className="text-dim">Your weekly averages will build up here.</p>;
  return (
    <table className="w-full num text-[15px] border-collapse">
      <thead><tr className="text-[13px] text-dim text-right"><th className="text-left font-medium pb-2">Week of</th><th className="font-medium pb-2">Kcal</th><th className="font-medium pb-2">Protein</th><th className="font-medium pb-2">Steps</th><th className="font-medium pb-2">Workouts</th></tr></thead>
      <tbody>{weeks.map((w) => (
        <tr key={w.weekStart} className="border-t border-line text-right">
          <th scope="row" className="text-left font-semibold py-3">{shortDate(w.weekStart)}</th>
          <td className="font-semibold">{w.averageKcal === null ? "" : whole(w.averageKcal)}</td>
          <td>{w.averageProteinG === null ? "" : `${whole(w.averageProteinG)} g`}</td>
          <td>{w.averageSteps === null ? "" : whole(w.averageSteps)}</td>
          <td>{w.workouts || ""}</td>
        </tr>))}</tbody>
    </table>
  );
}

function Maintenance({ data }: { data: AnalyticsDto }) {
  const refresh = useRefresh();
  const accept = useMutation({
    mutationFn: (kcal: number | null) => api.put("/profile/maintenance", { kcal }),
    onSuccess: async (_r, kcal) => { await refresh(); toast(kcal === null ? "Back to the formula" : "Target updated"); },
  });
  const { corrected, acceptedMaintenanceKcal: accepted } = data;
  return (
    <Block title="Your real maintenance">
      {corrected.status === "ready" ? (
        <p><span className="sign num text-[52px]">{whole(corrected.kcal)}</span> <span className="text-dim">kcal a day, from your own data</span></p>
      ) : <p>{corrected.reason}</p>}
      <p className="text-[14px] text-dim mt-1 num">Formula: {whole(data.formulaMaintenanceKcal)} kcal.{accepted !== null && ` Your target now uses ${whole(accepted)} kcal.`}</p>
      <div className="flex flex-wrap gap-3 mt-3 empty:hidden">
        {corrected.status === "ready" && corrected.kcal !== accepted && <button type="button" className="btn btn-main" disabled={accept.isPending} onClick={() => accept.mutate(corrected.kcal)}>Use it for my target</button>}
        {accepted !== null && <button type="button" className="btn" disabled={accept.isPending} onClick={() => accept.mutate(null)}>Go back to the formula</button>}
      </div>
      <FormError error={accept.error} />
      <How about="corrected" />
    </Block>
  );
}
