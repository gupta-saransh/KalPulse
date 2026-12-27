import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import type { DayDto, MealDto, WorkoutDto } from "../../shared/api.js";
import { addDays, isLocalDate, localTimeOf, wallTimeToInstant } from "../../shared/dates.js";
import { How } from "../components/How.js";
import { BackIcon, CheckIcon, GearIcon, NextIcon, PlusIcon } from "../components/Icons.js";
import { NeonTube } from "../components/NeonTube.js";
import { RunStrip } from "../components/RunStrip.js";
import { DeleteButton, Field, FormError, Loading, NumberInput, Problem, Sheet } from "../components/ui.js";
import { api } from "../lib/api.js";
import { clock, dayName, MEAL_LABELS, mealTitle, one, whole } from "../lib/format.js";
import { useDay, useRefresh } from "../lib/queries.js";

export function Today() {
  const location = useLocation();
  const [surge] = useState(() => (location.state as { surge?: boolean } | null)?.surge === true);
  // Forget the surge, so coming back later does not replay it.
  useEffect(() => {
    window.history.replaceState({}, "");
  }, []);
  return <DayView date="today" surge={surge} />;
}

export function DayScreen() {
  const { date = "" } = useParams();
  if (!isLocalDate(date)) return <Navigate to="/history" replace />;
  return <DayView date={date} />;
}

/** Says where the day is. Never good or bad, never about eating less. */
function coachLine(day: DayDto): string {
  const left = day.target.targetKcal - day.totals.kcal;
  if (day.meals.length === 0) return "The sign is off. Your first meal switches it on.";
  if (left < 0) return "Tomorrow's target stays exactly the same.";
  if (day.isComplete) return "Everything is logged. That is a full day.";
  if (left < 150) return "Right on the line.";
  if (day.meals.length === 1) return "Lights on. Keep the tempo.";
  return `${day.meals.length} beats in. The tempo is yours.`;
}

function DayView({ date, surge = false }: { date: string; surge?: boolean }) {
  const query = useDay(date);
  const navigate = useNavigate();
  const day = query.data;
  const isToday = date === "today" || day?.date === day?.today;

  if (query.isError && !day) return <div className="pt-[var(--top)]"><Problem error={query.error} retry={() => void query.refetch()} /></div>;
  if (!day) return <><div className="board h-[318px]" /><Loading /></>;

  const left = day.target.targetKcal - day.totals.kcal;
  return (
    <main className={isToday ? "pb-[calc(var(--tabs)+100px)]" : "pb-[calc(var(--bottom)+100px)]"}>
      <header className="board on-board">
        <div className="flex items-center justify-between min-h-11">
          {isToday && date === "today"
            ? <h1 className="sign text-[30px]">Today</h1>
            : (
              <div className="flex items-center -ml-3">
                <button type="button" className="icon-btn" aria-label="Back to history" onClick={() => navigate("/history")}><BackIcon /></button>
                <h1 className="sign text-[30px]">{dayName(day.date, day.today)}</h1>
              </div>
            )}
          {isToday && date === "today"
            ? <Link to="/settings" className="icon-btn -mr-2.5 text-board-dim" aria-label="Settings"><GearIcon /></Link>
            : (
              <div className="flex -mr-2.5">
                <Link className="icon-btn text-board-dim" aria-label="Day before" to={`/day/${addDays(day.date, -1)}`} replace><BackIcon /></Link>
                {day.date < day.today && <Link className="icon-btn text-board-dim" aria-label="Day after" to={`/day/${addDays(day.date, 1)}`} replace><NextIcon /></Link>}
              </div>
            )}
        </div>
        <div className="flex items-end justify-between gap-3 mt-3">
          <p className="min-w-0">
            <span className={`sign num block text-[104px] tracking-[-0.02em] ${surge ? "number-hit" : ""}`} style={left < 0 ? { color: "var(--over)" } : undefined}>{whole(Math.abs(left))}</span>
            <span className="block font-semibold mt-1">kcal {left < 0 ? "over" : isToday ? "left today" : "under target"}</span>
          </p>
          <p className="text-right text-board-dim text-[15px] num shrink-0">
            <span className="block text-board-ink font-bold text-[19px]">{whole(day.totals.kcal)}</span>of {whole(day.target.targetKcal)}
          </p>
        </div>
        <div className="mt-1 -mb-2"><NeonTube meals={day.meals.map((m) => m.totals.kcal)} target={day.target.targetKcal} surge={surge} /></div>
        <p className="text-board-dim text-[15px]">{coachLine(day)}</p>
      </header>

      <dl className="pad grid grid-cols-3 m-0 pt-4">
        {([["Protein", day.totals.proteinG], ["Carbs", day.totals.carbsG], ["Fat", day.totals.fatG]] as const).map(([label, grams], i) => (
          <div key={label} className={i ? "border-l border-line pl-4" : ""}>
            <dt className="text-[14px] text-dim">{label}</dt>
            <dd className={`m-0 sign num ${i ? "text-[26px] text-dim" : "text-[34px]"} h-9 flex items-end`}>{whole(grams)} g</dd>
          </div>
        ))}
      </dl>

      {isToday && <RunStrip streak={day.streak} />}
      <Meals day={day} />
      <Movement day={day} />
      <Complete day={day} />
      <div className="pad pt-2"><How about="target" label="How is the target calculated?" /></div>

      <div className={`dock ${date === "today" ? "dock-tabs" : "dock-base"}`}>
        <Link to={isToday ? "/add" : `/add?date=${day.date}`} className="btn btn-main btn-big no-underline"><PlusIcon />Add meal</Link>
      </div>
    </main>
  );
}

function Meals({ day }: { day: DayDto }) {
  return (
    <section className="pad pt-7">
      <h2 className="h2">Meals</h2>
      <div className="rows mt-1">
        {day.drafts.map((m) => <MealRow key={m.id} meal={m} />)}
        {day.meals.map((m) => <MealRow key={m.id} meal={m} />)}
        {day.meals.length + day.drafts.length === 0 && <p className="text-dim py-4">Nothing logged yet. A photo or a few words is enough.</p>}
      </div>
    </section>
  );
}

function MealRow({ meal }: { meal: MealDto }) {
  const draft = meal.status === "draft";
  return (
    <Link to={`/meal/${meal.id}`} className="row no-underline text-ink">
      {meal.hasPhoto && <img src={`/api/meals/${meal.id}/photo`} alt="" loading="lazy" className="w-12 h-12 object-cover rounded-lg bg-raise shrink-0" />}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold clamp">{mealTitle(meal)}</span>
        <span className="block text-[14px] text-dim">{draft ? "Not saved yet. Tap to finish." : `${MEAL_LABELS[meal.mealType]}, ${clock(meal.localTime)}`}</span>
      </span>
      {!draft && <span className="sign num text-[25px]">{whole(meal.totals.kcal)}</span>}
    </Link>
  );
}

function Movement({ day }: { day: DayDto }) {
  const [editSteps, setEditSteps] = useState(false);
  const [workout, setWorkout] = useState<WorkoutDto | "new" | null>(null);
  const steps = day.activity?.steps;
  return (
    <section className="pad pt-7">
      <h2 className="h2">Movement</h2>
      <div className="rows mt-1">
        <button type="button" className="row" onClick={() => setEditSteps(true)}>
          <span className="flex-1"><span className="block font-semibold">Steps</span>
            <span className="block text-[14px] text-dim">
              {day.activity ? (day.activity.activeKcal ? `${whole(day.activity.activeKcal)} kcal active` : day.activity.source === "manual" ? "Typed by you" : "From your iPhone") : "Tap to add"}
            </span></span>
          <span className="sign num text-[25px] text-cool">{steps == null ? "0" : whole(steps)}</span>
        </button>
        {day.workouts.map((w) => (
          <button type="button" key={w.id} className="row" onClick={() => setWorkout(w)}>
            <span className="flex-1 min-w-0"><span className="block font-semibold clamp">{w.type}</span>
              <span className="block text-[14px] text-dim">{clock(w.localTime)}{w.activeKcal ? `, ${whole(w.activeKcal)} kcal` : ""}</span></span>
            <span className="sign num text-[25px] text-hot">{w.durationMin ? `${whole(w.durationMin)} min` : "Done"}</span>
          </button>
        ))}
        <button type="button" className="row !min-h-[52px] text-lime-text font-semibold" onClick={() => setWorkout("new")}><PlusIcon size={20} />Add workout</button>
      </div>
      <Sheet open={editSteps} title="Steps" onClose={() => setEditSteps(false)}><StepsForm day={day} done={() => setEditSteps(false)} /></Sheet>
      <Sheet open={workout !== null} title={workout === "new" ? "Add workout" : "Workout"} onClose={() => setWorkout(null)}>
        <WorkoutForm day={day} workout={workout === "new" ? null : workout} done={() => setWorkout(null)} />
      </Sheet>
    </section>
  );
}

function StepsForm({ day, done }: { day: DayDto; done: () => void }) {
  const [steps, setSteps] = useState<number | null>(day.activity?.steps ?? null);
  const [kcal, setKcal] = useState<number | null>(day.activity?.activeKcal ?? null);
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: () => api.put(`/day/${day.date}/activity`, { steps: steps === null ? null : Math.round(steps), activeKcal: kcal }),
    onSuccess: async () => { await refresh(); done(); },
  });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Steps"><NumberInput decimals={0} value={steps} onChange={setSteps} /></Field>
        <Field label="Active kcal"><NumberInput decimals={0} value={kcal} onChange={setKcal} /></Field>
      </div>
      <p className="text-[14px] text-dim">What you type wins over the iPhone sync. Clear both to use the iPhone's numbers again. Burned calories are not added to your food budget.</p>
      <FormError error={save.error} />
      <button className="btn btn-main" disabled={save.isPending}>Save</button>
    </form>
  );
}

const WORKOUT_TYPES = ["Strength", "Run", "Walk", "Cycling", "Yoga", "Sport"];

function WorkoutForm({ day, workout, done }: { day: DayDto; workout: WorkoutDto | null; done: () => void }) {
  const zone = day.timeZone;
  const [type, setType] = useState(workout?.type ?? "Strength");
  const [time, setTime] = useState(workout?.localTime ?? (day.date === day.today ? localTimeOf(new Date(), zone) : "18:00"));
  const [minutes, setMinutes] = useState<number | null>(workout?.durationMin ?? null);
  const [kcal, setKcal] = useState<number | null>(workout?.activeKcal ?? null);
  const refresh = useRefresh();
  const after = { onSuccess: async () => { await refresh(); done(); } };
  const save = useMutation({
    mutationFn: () => {
      const same = workout?.localTime === time;
      const body = { type, durationMin: minutes, activeKcal: kcal, startedAt: same ? workout.startedAt : wallTimeToInstant(day.date, time, zone).toISOString() };
      return workout ? api.put(`/workouts/${workout.id}`, body) : api.post("/workouts", body);
    }, ...after,
  });
  const remove = useMutation({ mutationFn: () => api.del(`/workouts/${workout?.id}`), ...after });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="flex flex-wrap gap-2">
        {WORKOUT_TYPES.map((t) => (
          <button type="button" key={t} aria-pressed={type === t} onClick={() => setType(t)}
            className={`btn !min-h-11 !px-3.5 ${type === t ? "!border-hot !text-hot" : ""}`}>{t}</button>
        ))}
      </div>
      <Field label="Type"><input className="input" required maxLength={60} value={type} onChange={(e) => setType(e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Start"><input className="input !px-2.5" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Minutes"><NumberInput decimals={0} value={minutes} onChange={setMinutes} /></Field>
        <Field label="Kcal"><NumberInput decimals={0} value={kcal} onChange={setKcal} /></Field>
      </div>
      <FormError error={save.error ?? remove.error} />
      <button className="btn btn-main" disabled={save.isPending}>Save workout</button>
      {workout && <DeleteButton what="workout" busy={remove.isPending} onDelete={() => remove.mutate()} />}
    </form>
  );
}

function Complete({ day }: { day: DayDto }) {
  const refresh = useRefresh();
  const mark = useMutation({
    mutationFn: () => api.put(`/day/${day.date}/status`, { isComplete: !day.isComplete }),
    onSuccess: refresh,
  });
  if (day.meals.length === 0) return null;
  return (
    <section className="pad pt-7">
      <button type="button" role="switch" aria-checked={day.isComplete} disabled={mark.isPending} onClick={() => mark.mutate()} className="row border-y !border-line">
        <span className={`w-7 h-7 rounded-md grid place-items-center border-2 shrink-0 ${day.isComplete ? "bg-neon border-neon text-neon-ink" : "border-faint text-transparent"}`}><CheckIcon size={18} /></span>
        <span className="flex-1"><span className="block font-semibold">I logged everything {day.date === day.today ? "today" : "this day"}</span>
          <span className="block text-[14px] text-dim">Complete days teach the app your real maintenance.</span></span>
      </button>
      <FormError error={mark.error} />
      {day.weightKg !== null && <p className="text-[14px] text-dim pt-3">Weighed {one(day.weightKg)} kg</p>}
    </section>
  );
}
