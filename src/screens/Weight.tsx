import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { WeightDto, WeightsDto } from "../../shared/api.js";
import { BMI_OBESE_IN, BMI_OVERWEIGHT_IN } from "../../shared/calc/constants.js";
import { bmi } from "../../shared/calc/target.js";
import { addDays, localDateOf, localTimeOf, wallTimeToInstant } from "../../shared/dates.js";
import { WeightChart } from "../components/charts.js";
import { How } from "../components/How.js";
import { MinusIcon, PlusIcon } from "../components/Icons.js";
import { DeleteButton, Field, FormError, Header, Loading, NumberInput, Problem, Sheet, toast } from "../components/ui.js";
import { api } from "../lib/api.js";
import { dayName, kg, one } from "../lib/format.js";
import { useProfile, useRefresh, useWeights } from "../lib/queries.js";

export default function Weight() {
  const weights = useWeights();
  const profile = useProfile();
  const error = weights.error ?? profile.error;
  if (error && !weights.data) return <><Header title="Weight" /><Problem error={error} retry={() => { void weights.refetch(); void profile.refetch(); }} /></>;
  if (!weights.data || !profile.data) return <><Header title="Weight" /><Loading /></>;
  return <Loaded data={weights.data} zone={profile.data.profile.timeZone} />;
}

function Loaded({ data, zone }: { data: WeightsDto; zone: string }) {
  const [editing, setEditing] = useState<WeightDto | null>(null);
  const [all, setAll] = useState(false);
  const today = localDateOf(new Date(), zone);
  const trend = data.trend.at(-1)?.trendKg ?? 0;
  const month = data.trend.findLast((t) => t.date <= addDays(today, -28));
  const change = month ? trend - month.trendKg : null;
  const from = addDays(today, -89);
  const index = bmi(trend, data.heightCm);
  return (
    <main className="pb-[calc(var(--tabs)+24px)]">
      <Header title="Weight">
        <div className="flex items-end justify-between mt-4">
          <p><span className="sign num text-[92px] block">{kg(trend)}</span><span className="font-semibold">kg, 7 day trend</span></p>
          <p className="text-right text-board-dim text-[15px] num">
            {change !== null && <span className="block text-board-ink font-bold text-[17px]">{change > 0 ? "Up" : change < 0 ? "Down" : "Steady"} {one(Math.abs(change))} kg<span className="block font-normal text-board-dim text-[14px]">in four weeks</span></span>}
            <span className="block mt-2">Goal {kg(data.goalWeightKg)} kg</span>
          </p>
        </div>
      </Header>
      <QuickEntry start={data.weights[0]?.weightKg ?? trend} doneToday={data.weights[0]?.localDate === today} />
      <section className="pad pt-6">
        <h2 className="h2">Last 90 days</h2>
        <div className="-ml-1 mt-3"><WeightChart goal={data.goalWeightKg} trend={data.trend.filter((t) => t.date >= from)}
          weighIns={data.weights.filter((w) => w.localDate >= from).map((w) => ({ date: w.localDate, weightKg: w.weightKg }))} /></div>
        <How about="trend" label="Why a trend?" />
      </section>
      <section className="pad pt-5">
        <h2 className="h2">Weigh-ins</h2>
        <div className="rows mt-1">
          {(all ? data.weights : data.weights.slice(0, 7)).map((w) => (
            <button type="button" key={w.id} className="row !min-h-[52px]" onClick={() => setEditing(w)}>
              <span className="flex-1 font-semibold">{dayName(w.localDate, today)}</span><span className="sign num text-[24px]">{kg(w.weightKg)}</span>
            </button>
          ))}
        </div>
        {!all && data.weights.length > 7 && <button type="button" className="btn w-full mt-3" onClick={() => setAll(true)}>Show all {data.weights.length}</button>}
      </section>
      <section className="pad pt-6 text-[14px] text-dim">
        <p className="num">BMI {index.toFixed(1)}. Indian guideline cutoffs: {BMI_OVERWEIGHT_IN} overweight, {BMI_OBESE_IN} obese.</p>
        <How about="bmi" />
      </section>
      <Sheet open={editing !== null} title="Weigh-in" onClose={() => setEditing(null)}>{editing && <EditForm entry={editing} zone={zone} today={today} done={() => setEditing(null)} />}</Sheet>
    </main>
  );
}

function QuickEntry({ start, doneToday }: { start: number; doneToday: boolean }) {
  const [value, setValue] = useState<number | null>(start);
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: () => api.post("/weights", { weightKg: value, measuredAt: new Date().toISOString() }),
    onSuccess: async () => { await refresh(); toast("Weight logged"); },
  });
  const move = (by: number) => setValue((v) => Math.round(((v ?? start) + by) * 10) / 10);
  return (
    <form className="pad pt-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-dim text-[14px] mb-2">{doneToday ? "Logged today. You can add another." : "What does the scale say?"}</p>
      <div className="flex gap-3">
        <div className="flex flex-1 items-center border border-line rounded-[10px] bg-raise">
          <button type="button" className="icon-btn !h-14 !w-12" aria-label="Less" onClick={() => move(-0.1)}><MinusIcon /></button>
          <NumberInput aria-label="Weight in kilograms" value={value} onChange={setValue} className="sign text-[32px]! flex-1 w-full min-w-0 h-14 text-center bg-transparent border-0 outline-none" />
          <button type="button" className="icon-btn !h-14 !w-12" aria-label="More" onClick={() => move(0.1)}><PlusIcon /></button>
        </div>
        <button className="btn btn-main !min-h-[58px] !px-7" disabled={!value || save.isPending}>Log</button>
      </div>
      <FormError error={save.error} />
    </form>
  );
}

function EditForm({ entry, zone, today, done }: { entry: WeightDto; zone: string; today: string; done: () => void }) {
  const [value, setValue] = useState<number | null>(entry.weightKg);
  const [date, setDate] = useState(entry.localDate);
  const refresh = useRefresh();
  const after = { onSuccess: async () => { await refresh(); done(); } };
  const save = useMutation({
    mutationFn: () => api.put(`/weights/${entry.id}`, { weightKg: value, measuredAt: date === entry.localDate ? entry.measuredAt : wallTimeToInstant(date, localTimeOf(new Date(entry.measuredAt), zone), zone).toISOString() }), ...after,
  });
  const remove = useMutation({ mutationFn: () => api.del(`/weights/${entry.id}`), ...after });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Weight, kg"><NumberInput value={value} onChange={setValue} /></Field>
        <Field label="Day"><input className="input" type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      <FormError error={save.error ?? remove.error} />
      <button className="btn btn-main" disabled={!value || save.isPending}>Save</button>
      <DeleteButton what="weigh-in" busy={remove.isPending} onDelete={() => remove.mutate()} />
    </form>
  );
}
