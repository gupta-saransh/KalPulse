import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { MEAL_TYPES, type AnalyseResponse, type FoodDto, type ItemDto, type ItemInput, type MealDto, type MealType } from "../../shared/api.js";
import { sumMacros, withGrams, withQuantity } from "../../shared/calc/nutrition.js";
import { localDateOf, localTimeOf, wallTimeToInstant } from "../../shared/dates.js";
import { FoodPicker } from "../components/FoodPicker.js";
import { DownIcon, PlusIcon, TrashIcon } from "../components/Icons.js";
import { DeleteButton, Field, FormError, Header, Loading, NumberInput, Problem, Segments, Sheet, Stepper, toast } from "../components/ui.js";
import { api, ApiFail, messageOf } from "../lib/api.js";
import { MEAL_LABELS, mealTypeNow, whole } from "../lib/format.js";
import { useMeal, useProfile, useRefresh } from "../lib/queries.js";

interface Row { key: string; base: ItemInput; now: ItemInput; note: string | null; unsure: boolean }

let keys = 0;
const newKey = () => `new-${++keys}`;

function toRow(item: ItemDto): Row {
  const { confidence, assumption, aiOriginalGrams: _g, aiOriginalKcal: _k, ...rest } = item;
  return { key: item.id, base: rest, now: rest, note: assumption, unsure: confidence === "low" };
}
function foodRow(food: FoodDto): Row {
  const f = food.gramsPerUnit / 100;
  const item: ItemInput = {
    foodId: food.id, name: food.name, quantity: 1, unit: food.defaultUnit, grams: food.gramsPerUnit, source: "food_table",
    kcal: Math.round(food.kcalPer100g * f), proteinG: Math.round(food.proteinPer100g * f * 10) / 10,
    carbsG: Math.round(food.carbsPer100g * f * 10) / 10, fatG: Math.round(food.fatPer100g * f * 10) / 10,
  };
  return { key: newKey(), base: item, now: item, note: null, unsure: false };
}
function blankRow(name: string): Row {
  const item: ItemInput = { foodId: null, name, quantity: 1, unit: "serving", grams: 0, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, source: "manual" };
  return { key: newKey(), base: item, now: item, note: null, unsure: false };
}

export function Review() {
  const { id } = useParams();
  const meal = useMeal(id);
  const profile = useProfile();
  if (meal.isError || profile.isError) return <><Header title="Meal" back="/" /><Problem error={meal.error ?? profile.error} retry={() => { void meal.refetch(); void profile.refetch(); }} /></>;
  if (!profile.data || (id && !meal.data)) return <><Header title="Meal" back="/" /><Loading /></>;
  return <Editor key={id ?? "new"} meal={meal.data ?? null} zone={profile.data.profile.timeZone} />;
}

interface Start { analyse?: boolean; eatenAt?: string; mealType?: MealType; description?: string }

function Editor({ meal, zone }: { meal: MealDto | null; zone: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const refresh = useRefresh();
  const [start] = useState(() => (location.state ?? {}) as Start);
  const first = meal?.eatenAt ?? start.eatenAt ?? new Date().toISOString();
  const today = localDateOf(new Date(), zone);

  const [rows, setRows] = useState<Row[]>(() => (meal?.items ?? []).map(toRow));
  const [type, setType] = useState<MealType>(meal?.mealType ?? start.mealType ?? mealTypeNow(zone));
  const [text, setText] = useState(meal?.description ?? start.description ?? "");
  const [date, setDate] = useState(localDateOf(new Date(first), zone));
  const [time, setTime] = useState(localTimeOf(new Date(first), zone));
  const [question, setQuestion] = useState<AnalyseResponse["question"]>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState(false);
  const isDraft = meal?.status === "draft";
  const isSaved = meal?.status === "confirmed";

  const estimate = useMutation({
    mutationFn: (answer: { question: string; answer: string } | null) =>
      api.post<AnalyseResponse>(`/meals/${meal?.id}/analyse`, { description: text, answer }),
    onSuccess: (result) => {
      client.setQueryData(["meal", result.meal.id], result.meal);
      setRows(result.meal.items.map(toRow));
      setQuestion(result.question);
      setNote(result.note);
    },
  });
  const asked = useRef(false);
  useEffect(() => {
    if (!start.analyse || asked.current || !isDraft || (meal?.items.length ?? 0) > 0) return;
    asked.current = true;
    window.history.replaceState({}, "");
    estimate.mutate(null);
  }, [start, isDraft, meal, estimate]);

  const totals = sumMacros(rows.map((r) => r.now));
  const save = useMutation({
    mutationFn: () => {
      const same = date === localDateOf(new Date(first), zone) && time === localTimeOf(new Date(first), zone);
      const body = {
        eatenAt: same ? first : wallTimeToInstant(date, time, zone).toISOString(), mealType: type, description: text,
        items: rows.map((r) => ({ ...r.now, id: r.key.startsWith("new-") ? undefined : r.key })),
      };
      return meal ? api.put<MealDto>(`/meals/${meal.id}`, body) : api.post<MealDto>("/meals", body);
    },
    onSuccess: async (result) => {
      await refresh();
      void navigate(result.localDate === today ? "/" : `/day/${result.localDate}`, { replace: true, state: { surge: !isSaved } });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/meals/${meal?.id}`),
    onSuccess: async () => {
      client.removeQueries({ queryKey: ["meal", meal?.id] });
      void navigate(date === today ? "/" : `/day/${date}`, { replace: true });
      await refresh();
    },
  });

  const patch = (key: string, next: (row: Row) => Row) => setRows((all) => all.map((r) => (r.key === key ? next(r) : r)));
  const failure = estimate.error;
  const canRetry = !(failure instanceof ApiFail && ["ai_limit", "ai_unavailable"].includes(failure.code));
  const back = isSaved && date !== today ? `/day/${date}` : "/";

  return (
    <main className="pb-[calc(var(--bottom)+116px)]">
      <Header title={isSaved ? MEAL_LABELS[type] : estimate.isPending ? "Reading the plate" : "Check and save"} back={back}>
        {meal?.hasPhoto && (
          <div className="relative overflow-hidden rounded-xl mt-3">
            <div className="flex gap-2 overflow-x-auto snap-x snap-mandatory">
              {Array.from({ length: meal.photoCount }, (_, i) => (
                <img key={i} src={`/api/meals/${meal.id}/photo/${i}`} alt={meal.photoCount > 1 ? `Photo ${i + 1} of your meal` : "Your meal"} className={`${meal.photoCount > 1 ? "w-[86%]" : "w-full"} h-52 shrink-0 snap-start object-cover block rounded-xl bg-board-line`} />
              ))}
            </div>
            {estimate.isPending && <span className="scan absolute inset-x-0 h-[3px]" style={{ background: "var(--neon)", boxShadow: "0 0 22px 5px var(--neon)" }} />}
          </div>
        )}
        {estimate.isPending && <p className="text-board-dim mt-3" role="status">Working out what is on it. This takes a few seconds.</p>}
      </Header>

      <div className="pad pt-5 grid gap-5">
        {failure && !estimate.isPending && (
          <div role="alert" className="border-l-4 border-warm pl-4 py-1">
            <p className="font-semibold">{messageOf(failure)}</p>
            <div className="flex gap-3 mt-3">
              {canRetry && <button type="button" className="btn" onClick={() => estimate.mutate(null)}>Try again</button>}
              <button type="button" className="btn" onClick={() => setAdding(true)}>Add items myself</button>
            </div>
          </div>
        )}
        {question && !estimate.isPending && (
          <div className="border-l-4 border-lime pl-4 py-1">
            <p className="font-semibold text-[18px]">{question.text}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {question.options.map((o) => <button key={o} type="button" className="btn !min-h-11" onClick={() => { const q = question.text; setQuestion(null); estimate.mutate({ question: q, answer: o }); }}>{o}</button>)}
              <button type="button" className="btn btn-quiet" onClick={() => setQuestion(null)}>Skip</button>
            </div>
          </div>
        )}
        {note && !estimate.isPending && <p className="text-dim">{note}</p>}

        {estimate.isPending && rows.length === 0 ? <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-16" />)}</div> : (
          <section aria-label="Items">
            {rows.map((row) => (
              <ItemRow key={row.key} row={row} open={open === row.key} onToggle={() => setOpen(open === row.key ? null : row.key)}
                onChange={(next) => patch(row.key, next)} onRemove={() => setRows((all) => all.filter((r) => r.key !== row.key))} />
            ))}
            {rows.length === 0 && !failure && <p className="text-dim pb-2">No items yet.</p>}
            <button type="button" className="row !border-b-0 text-lime-text font-semibold" onClick={() => setAdding(true)}><PlusIcon size={20} />Add item</button>
          </section>
        )}

        <Segments label="Meal" value={type} onChange={setType} options={MEAL_TYPES.map((t) => ({ value: t, label: MEAL_LABELS[t] }))} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day"><input className="input" type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Time"><input className="input" type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></Field>
        </div>
        <Field label="Notes"><textarea className="input" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        {isDraft && !failure && rows.length > 0 && <button type="button" className="btn" disabled={estimate.isPending} onClick={() => estimate.mutate(null)}>Estimate again with these notes</button>}
        {isSaved && <button type="button" className="btn" onClick={() => setNaming(true)}>Save as a regular</button>}
        <FormError error={remove.error} />
        {meal && <DeleteButton what="meal" busy={remove.isPending} onDelete={() => remove.mutate()} />}
      </div>

      <div className="dock dock-base">
        <FormError error={save.error} />
        <div className="flex items-center gap-4">
          <p className="shrink-0"><span className="sign num block text-[40px]">{whole(totals.kcal)}</span><span className="text-[13px] text-dim num">kcal, {whole(totals.proteinG)} g protein</span></p>
          <button type="button" className="btn btn-main btn-big" disabled={rows.length === 0 || rows.some((r) => !r.now.name.trim()) || save.isPending || estimate.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving" : "Save"}</button>
        </div>
      </div>

      <Sheet open={adding} title="Add item" onClose={() => setAdding(false)}>
        <FoodPicker onPick={(food) => { setRows((all) => [...all, foodRow(food)]); setAdding(false); }}
          onManual={(name) => { const row = blankRow(name); setRows((all) => [...all, row]); setOpen(row.key); setAdding(false); }} />
      </Sheet>
      <Sheet open={naming} title="Save as a regular" onClose={() => setNaming(false)}>
        {meal && <NameForm mealId={meal.id} suggestion={text.slice(0, 80) || rows[0]?.now.name || ""} done={() => setNaming(false)} />}
      </Sheet>
    </main>
  );
}

function NameForm({ mealId, suggestion, done }: { mealId: string; suggestion: string; done: () => void }) {
  const [name, setName] = useState(suggestion);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.post("/saved-meals", { mealId, name }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["saved"] }); toast("Saved. Find it under Add meal."); done(); },
  });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name"><input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <FormError error={save.error} />
      <button className="btn btn-main" disabled={save.isPending}>Save</button>
    </form>
  );
}

function ItemRow({ row, open, onToggle, onChange, onRemove }: {
  row: Row; open: boolean; onToggle: () => void; onChange: (next: (row: Row) => Row) => void; onRemove: () => void;
}) {
  const { now } = row;
  const typed = (key: "kcal" | "proteinG" | "carbsG" | "fatG", value: number | null) =>
    onChange((r) => { const next = { ...r.now, [key]: value ?? 0, source: "manual" as const, foodId: null }; return { ...r, now: next, base: next }; });
  return (
    <div className="border-b border-line py-3">
      <button type="button" className="flex items-center gap-3 w-full text-left bg-transparent border-0 p-0 min-h-11" aria-expanded={open} onClick={onToggle}>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-[17px]">{now.name || "Unnamed"}</span>
          <span className="block text-[14px] text-dim num">
            {whole(now.grams)} g{now.source === "ai_estimate" && <span className="text-warm font-semibold">, {row.unsure ? "rough estimate" : "estimate"}</span>}
          </span>
        </span>
        <span className="sign num text-[28px]">{whole(now.kcal)}</span>
        <span className={`text-faint transition-transform ${open ? "rotate-180" : ""}`}><DownIcon size={18} /></span>
      </button>
      <div className="flex items-center gap-3 mt-2">
        <Stepper label={`${now.name} quantity`} value={now.quantity} step={now.quantity < 1 ? 0.25 : 0.5} decimals={2}
          onChange={(q) => onChange((r) => ({ ...r, now: { ...withQuantity(r.base, q), name: r.now.name, unit: r.now.unit } }))} />
        <span className="text-dim flex-1 min-w-0 clamp">{now.unit}</span>
        <button type="button" className="icon-btn text-faint -mr-2.5" aria-label={`Remove ${now.name}`} onClick={onRemove}><TrashIcon size={20} /></button>
      </div>
      {row.note && <p className="text-[14px] text-dim mt-2">{row.note}</p>}
      {open && (
        <div className="grid gap-3 mt-4 pb-2">
          <Field label="Name"><input className="input" maxLength={120} value={now.name} onChange={(e) => { const name = e.target.value; onChange((r) => ({ ...r, now: { ...r.now, name }, base: { ...r.base, name } })); }} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Unit"><input className="input" maxLength={40} value={now.unit} onChange={(e) => { const unit = e.target.value; onChange((r) => ({ ...r, now: { ...r.now, unit }, base: { ...r.base, unit } })); }} onBlur={() => !now.unit.trim() && onChange((r) => ({ ...r, now: { ...r.now, unit: "serving" }, base: { ...r.base, unit: "serving" } }))} /></Field>
            <Field label="Grams"><NumberInput value={now.grams} onChange={(g) => g !== null && onChange((r) => ({ ...r, now: withGrams({ ...withQuantity(r.base, r.now.quantity) }, g) }))} onBlur={() => onChange((r) => (r.now.grams > 0 && r.now.quantity > 0 ? { ...r, base: r.now } : r))} /></Field>
            <Field label="Kcal"><NumberInput decimals={0} value={now.kcal} onChange={(n) => typed("kcal", n)} /></Field>
            <Field label="Protein, g"><NumberInput value={now.proteinG} onChange={(n) => typed("proteinG", n)} /></Field>
            <Field label="Carbs, g"><NumberInput value={now.carbsG} onChange={(n) => typed("carbsG", n)} /></Field>
            <Field label="Fat, g"><NumberInput value={now.fatG} onChange={(n) => typed("fatG", n)} /></Field>
          </div>
        </div>
      )}
    </div>
  );
}
