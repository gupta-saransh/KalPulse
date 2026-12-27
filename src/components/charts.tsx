import type { ReactNode } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendPoint } from "../../shared/calc/trend.js";
import { dateRange } from "../../shared/dates.js";
import { kg, shortDate, whole } from "../lib/format.js";

const tick = { fill: "var(--dim)", fontSize: 12 };
const margin = { top: 14, right: 6, bottom: 0, left: 0 };

function Tip({ active, label, payload, render }: {
  active?: boolean; label?: string; payload?: readonly { payload?: unknown }[]; render: (row: never) => ReactNode;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row || !label) return null;
  return (
    <div className="bg-ink text-bg rounded-lg px-3 py-2 text-[14px] num">
      <div className="opacity-75">{shortDate(label)}</div>
      {render(row as never)}
    </div>
  );
}

const axis = (count: number) => ({
  dataKey: "date", tickFormatter: shortDate, tick, tickLine: false, axisLine: { stroke: "var(--line)" },
  minTickGap: 48, interval: count < 10 ? 0 : ("preserveStartEnd" as const), height: 26,
});

/** Even steps from one clean number to another, three to five of them. */
function ticks(low: number, high: number, steps: number[]): number[] {
  const step = steps.find((s) => Math.ceil(high / s) - Math.floor(low / s) <= 4) ?? steps.at(-1) ?? 1;
  const out: number[] = [];
  for (let v = Math.floor(low / step) * step; v < high + step; v += step) out.push(v);
  return out;
}

interface WeightRow { date: string; trend: number | null; single: number | null }

export function WeightChart({ weighIns, trend, goal, height = 220 }: {
  weighIns: { date: string; weightKg: number }[]; trend: TrendPoint[]; goal: number; height?: number;
}) {
  const dates = [...weighIns.map((w) => w.date), ...trend.map((t) => t.date)].sort();
  const [first, last] = [dates[0], dates.at(-1)];
  if (!first || !last) return null;
  const byTrend = new Map(trend.map((t) => [t.date, t.trendKg]));
  const byDay = new Map(weighIns.map((w) => [w.date, w.weightKg]));
  const data: WeightRow[] = dateRange(first, last).map((date) => ({ date, trend: byTrend.get(date) ?? null, single: byDay.get(date) ?? null }));
  const values = data.flatMap((d) => [d.trend, d.single]).filter((n): n is number => n !== null);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  // The goal line shows once it is close. Before that it would flatten the trend.
  const showGoal = goal >= lo - 4 && goal <= hi + 4;
  const marks = ticks(Math.min(lo, showGoal ? goal : lo) - 0.2, Math.max(hi, showGoal ? goal : hi) + 0.2, [1, 2, 5, 10, 20]);
  return (
    <div style={{ height }} role="img" aria-label={`Weight trend from ${kg(data[0]?.trend ?? lo)} to ${kg(trend.at(-1)?.trendKg ?? hi)} kilograms`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={margin} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis {...axis(data.length)} />
          <YAxis domain={[marks[0] ?? 0, marks.at(-1) ?? 1]} ticks={marks} tick={tick} tickLine={false} axisLine={false} width={34} />
          {showGoal && <ReferenceLine y={goal} stroke="var(--dim)" strokeWidth={1.5} strokeDasharray="6 4"
            label={{ value: `Goal ${kg(goal)}`, position: "insideBottomRight", fill: "var(--dim)", fontSize: 12 }} />}
          <Tooltip cursor={{ stroke: "var(--faint)" }} content={(p) => <Tip {...(p as object)} render={(r: WeightRow) => (
            <>{r.trend !== null && <div>Trend <b>{kg(r.trend)} kg</b></div>}{r.single !== null && <div>Weighed {kg(r.single)} kg</div>}</>
          )} />} />
          <Scatter dataKey="single" fill="var(--faint)" fillOpacity={0.55} isAnimationActive={false}
            shape={(p: { cx?: number; cy?: number }) => (p.cx && p.cy ? <circle cx={p.cx} cy={p.cy} r={2.6} fill="var(--faint)" fillOpacity={0.6} /> : <g />)} />
          <Line dataKey="trend" type="monotone" stroke="var(--lime)" strokeWidth={2.5} dot={data.length < 3} connectNulls isAnimationActive={false}
            activeDot={{ r: 5, fill: "var(--lime)", stroke: "var(--bg)", strokeWidth: 2 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

interface DayRow { date: string; value: number | null }

export function DayBars({ data, color, unit, target, height = 170 }: {
  data: DayRow[]; color: string; unit: string; target?: number; height?: number;
}) {
  const top = Math.max(target ?? 0, ...data.map((d) => d.value ?? 0));
  const marks = ticks(0, Math.max(top, 400), [100, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000]);
  return (
    <div style={{ height }} role="img" aria-label={`${unit} by day`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={margin} accessibilityLayer={false} barCategoryGap={data.length > 100 ? 0 : 2}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis {...axis(data.length)} />
          <YAxis domain={[0, marks.at(-1) ?? 1]} ticks={marks} tick={tick} tickLine={false} axisLine={false} width={46} tickFormatter={whole} />
          <Tooltip cursor={{ fill: "var(--line)", fillOpacity: 0.5 }} content={(p) => <Tip {...(p as object)} render={(r: DayRow) => (
            <div>{r.value === null ? "Nothing logged" : <b>{whole(r.value)} {unit}</b>}{target && r.value !== null ? <div>Target {whole(target)}</div> : null}</div>
          )} />} />
          <Bar dataKey="value" fill={color} maxBarSize={24} radius={data.length > 100 ? 0 : [3, 3, 0, 0]} isAnimationActive={false} />
          {target && <ReferenceLine y={target} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="6 4" />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
