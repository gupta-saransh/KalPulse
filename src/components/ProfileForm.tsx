import { useMemo, useState } from "react";
import type { ProfileInput } from "../../shared/api.js";
import { ACTIVITY_FACTORS } from "../../shared/calc/constants.js";
import { dailyTarget, formulaMaintenance, type ActivityLevel } from "../../shared/calc/target.js";
import { ageOn, isLocalDate, localDateOf } from "../../shared/dates.js";
import { whole } from "../lib/format.js";
import { How } from "./How.js";
import { Field, FormError, NumberInput, Segments } from "./ui.js";

const ACTIVITY: Record<ActivityLevel, string> = {
  sedentary: "Mostly sitting",
  light: "Light: some walking, 1 to 3 workouts a week",
  moderate: "Moderate: 3 to 5 workouts a week",
  very: "Very active: hard training most days",
};
/** Some browsers still use the old name. */
const phoneZone = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone;
};
const PACES = [0, 0.25, 0.4, 0.5];

export type ProfileValues = ProfileInput & { weightKg?: number };

export function ProfileForm({ start, weightKg, maintenance, askWeight = false, busy, error, submitLabel, onSubmit }: {
  start?: ProfileInput; weightKg?: number; maintenance?: number | null; askWeight?: boolean; busy: boolean; error: unknown;
  submitLabel: string; onSubmit: (values: ProfileValues) => void;
}) {
  const [height, setHeight] = useState<number | null>(start?.heightCm ?? null);
  const [weight, setWeight] = useState<number | null>(weightKg ?? null);
  const [birthDate, setBirthDate] = useState(start?.birthDate ?? "");
  const [sex, setSex] = useState<"male" | "female" | "">(start?.sexForFormula ?? "");
  const [activity, setActivity] = useState<ActivityLevel>(start?.activityLevel ?? "light");
  const [goal, setGoal] = useState<number | null>(start?.goalWeightKg ?? null);
  const [pace, setPace] = useState(start?.targetPaceKgPerWeek ?? 0.4);
  const [override, setOverride] = useState<number | null>(start?.calorieTargetOverride ?? null);
  const [timeZone, setTimeZone] = useState(start?.timeZone ?? phoneZone());
  const zones = useMemo(() => [...new Set([timeZone, "Asia/Kolkata", ...Intl.supportedValuesOf("timeZone")])], [timeZone]);

  const ready = height && weight && goal && sex && isLocalDate(birthDate);
  const target = ready
    ? dailyTarget({
        maintenanceKcal: maintenance ?? formulaMaintenance(
          { weightKg: weight, heightCm: height, ageYears: ageOn(birthDate, localDateOf(new Date(), timeZone)), sex }, activity),
        weightKg: weight, heightCm: height, sex, goalWeightKg: goal, paceKgPerWeek: pace, overrideKcal: override,
      })
    : null;

  return (
    <form className="grid gap-6" onSubmit={(e) => {
      e.preventDefault();
      if (!ready) return;
      onSubmit({
        heightCm: height, birthDate, sexForFormula: sex, activityLevel: activity, goalWeightKg: goal, targetPaceKgPerWeek: pace,
        calorieTargetOverride: override, timeZone, ...(askWeight ? { weightKg: weight } : {}),
      });
    }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Height, cm"><NumberInput required value={height} onChange={setHeight} placeholder="170" /></Field>
        {askWeight
          ? <Field label="Weight now, kg"><NumberInput required value={weight} onChange={setWeight} placeholder="75" /></Field>
          : <Field label="Goal weight, kg"><NumberInput required value={goal} onChange={setGoal} /></Field>}
        <Field label="Birth date"><input className="input" type="date" required value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></Field>
        {askWeight && <Field label="Goal weight, kg"><NumberInput required value={goal} onChange={setGoal} placeholder="68" /></Field>}
        {!askWeight && (
          <Field label="Own target, kcal"><NumberInput decimals={0} value={override} onChange={setOverride} placeholder="Automatic" /></Field>
        )}
      </div>
      <div>
        <p className="text-[14px] text-dim">Formula to use</p>
        <Segments label="Formula to use" value={sex} onChange={setSex} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} />
      </div>
      <Field label="A normal week">
        <select className="input" value={activity} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
          {(Object.keys(ACTIVITY_FACTORS) as ActivityLevel[]).map((level) => <option key={level} value={level}>{ACTIVITY[level]}</option>)}
        </select>
      </Field>
      <div>
        <p className="text-[14px] text-dim">Pace, kg a week</p>
        <Segments label="Pace" value={pace} onChange={setPace}
          options={[...new Set([...PACES, pace])].sort((a, b) => a - b).map((p) => ({ value: p, label: p === 0 ? "Hold" : String(p) }))} />
      </div>
      <Field label="Time zone" hint="Decides which day a late dinner belongs to.">
        <select className="input" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
          {zones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
        </select>
      </Field>
      {target && (
        <div className="border-t border-line pt-5" aria-live="polite">
          <p className="text-dim">Your daily target</p>
          <p className="sign text-[64px] num mt-1">{whole(target.targetKcal)} <span className="text-[26px] text-dim">kcal</span></p>
          {target.notes.map((n) => <p key={n} className="text-[15px] mt-1.5">{n}</p>)}
          <How about="target" />
        </div>
      )}
      <FormError error={error} />
      <button className="btn btn-main btn-big" disabled={!ready || busy}>{busy ? "Saving" : submitLabel}</button>
    </form>
  );
}
