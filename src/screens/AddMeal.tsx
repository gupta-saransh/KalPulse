import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { MAX_PHOTOS, MEAL_TIMES, MEAL_TYPES, type MealDto, type MealType } from "../../shared/api.js";
import { isLocalDate, localDateOf, localTimeOf, wallTimeToInstant } from "../../shared/dates.js";
import { CameraIcon, CloseIcon, ImageIcon, PlusIcon } from "../components/Icons.js";
import { Field, FormError, Header, Loading, Segments, toast } from "../components/ui.js";
import { api } from "../lib/api.js";
import { MEAL_LABELS, mealTitle, mealTypeNow, whole } from "../lib/format.js";
import { shrinkPhoto } from "../lib/photo.js";
import { useMe, useProfile, useRecent, useRefresh, useSaved } from "../lib/queries.js";

export function AddMeal() {
  const profile = useProfile();
  if (!profile.data) return <><Header title="Add meal" back="/" /><Loading /></>;
  return <AddForm zone={profile.data.profile.timeZone} />;
}

function AddForm({ zone }: { zone: string }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const refresh = useRefresh();
  const me = useMe();
  const saved = useSaved();
  const recent = useRecent();
  const today = localDateOf(new Date(), zone);
  const asked = params.get("date") ?? "";
  const isPast = isLocalDate(asked) && asked < today;

  const [type, setType] = useState<MealType>(() => mealTypeNow(zone));
  const [date, setDate] = useState(isPast ? asked : today);
  const [time, setTime] = useState(() => (isPast ? MEAL_TIMES[mealTypeNow(zone)] : localTimeOf(new Date(), zone)));
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState("");
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = photos.map((p) => URL.createObjectURL(p));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);

  const when = () => ({ eatenAt: wallTimeToInstant(date, time, zone).toISOString(), mealType: type });
  const pick = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    const room = MAX_PHOTOS - photos.length;
    const ready = await Promise.allSettled(files.slice(0, room).map(shrinkPhoto));
    const good = ready.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    setPhotos((old) => [...old, ...good].slice(0, MAX_PHOTOS));
    if (good.length < ready.length) setPhotoError("A photo could not be opened. Try another one.");
    else setPhotoError(files.length > room ? `A meal can have up to ${MAX_PHOTOS} photos.` : "");
  };

  const draft = useMutation({
    mutationFn: () => {
      const form = new FormData();
      const { eatenAt, mealType } = when();
      form.set("eatenAt", eatenAt);
      form.set("mealType", mealType);
      form.set("description", text);
      for (const photo of photos) form.append("photo", photo);
      return api.post<MealDto>("/meals/drafts", form);
    },
    onSuccess: (meal) => {
      client.setQueryData(["meal", meal.id], meal);
      void navigate(`/meal/${meal.id}`, { replace: true, state: { analyse: me.data?.aiAvailable !== false } });
    },
  });
  const log = useMutation({
    mutationFn: (path: string) => api.post<MealDto>(path, when()),
    onSuccess: async (meal) => {
      await refresh();
      toast(`${MEAL_LABELS[meal.mealType]} logged`);
      void navigate(meal.localDate === today ? "/" : `/day/${meal.localDate}`, { replace: true, state: { surge: true } });
    },
  });
  const byHand = () => navigate("/meal/new", { replace: true, state: { ...when(), description: text } });
  const ready = photos.length > 0 || Boolean(text.trim());

  return (
    <main className="pb-[calc(var(--bottom)+110px)]">
      <Header title="Add meal" back={isPast ? `/day/${asked}` : "/"}>
        {previews.length > 0 ? (
          <>
            <div className={`grid gap-3 mt-4 ${previews.length > 1 ? "grid-cols-2" : ""}`}>
              {previews.map((url, i) => (
                <div key={url} className="relative">
                  <img src={url} alt={`Photo ${i + 1} of your meal`} className={`block w-full object-cover rounded-xl ${previews.length > 1 ? "h-36" : "h-56"}`} />
                  <button type="button" className="icon-btn absolute top-2 right-2 !bg-board text-board-ink" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((all) => all.filter((_, n) => n !== i))}><CloseIcon /></button>
                </div>
              ))}
            </div>
            {previews.length < MAX_PHOTOS && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <button type="button" className="btn !border-board-line" onClick={() => camera.current?.click()}><CameraIcon size={20} />Another photo</button>
                <button type="button" className="btn !border-board-line" onClick={() => gallery.current?.click()}><ImageIcon size={20} />Gallery</button>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-[3fr_2fr] gap-3 mt-4">
            <button type="button" className="btn btn-main h-28 !flex-col !text-[18px]" onClick={() => camera.current?.click()}><CameraIcon size={32} />Take photo</button>
            <button type="button" className="btn h-28 !flex-col !border-board-line" onClick={() => gallery.current?.click()}><ImageIcon size={28} />Gallery</button>
          </div>
        )}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
        {photoError && <p role="alert" className="mt-3 font-semibold">{photoError}</p>}
      </Header>

      <div className="pad grid gap-5 pt-5">
        <Field label="What is it?" hint="Name the food and the amount too. It gives a closer estimate than a photo alone.">
          <textarea className="input" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="2 rotis with ghee, 1 katori dal, home cooked" />
        </Field>
        <Segments label="Meal" value={type} onChange={(t) => { setType(t); if (date < today) setTime(MEAL_TIMES[t]); }} options={MEAL_TYPES.map((t) => ({ value: t, label: MEAL_LABELS[t] }))} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day"><input className="input" type="date" max={today} required value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Time"><input className="input" type="time" required value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></Field>
        </div>
        <FormError error={draft.error ?? log.error} />
      </div>

      <QuickList title="Your regulars" empty="Save a meal you eat often and it shows up here for one-tap logging." loading={saved.isPending} disabled={log.isPending}
        rows={(saved.data ?? []).map((s) => ({ id: s.id, title: s.name, kcal: s.totals.kcal, path: `/saved-meals/${s.id}/log` }))} onLog={(p) => log.mutate(p)} />
      <QuickList title="Recent" empty="Meals you log will be here to repeat." loading={recent.isPending} disabled={log.isPending}
        rows={(recent.data ?? []).slice(0, 8).map((m) => ({ id: m.id, title: mealTitle(m), kcal: m.totals.kcal, path: `/meals/${m.id}/repeat` }))} onLog={(p) => log.mutate(p)} />

      <div className="dock dock-base grid grid-cols-[auto_1fr] gap-3">
        <button type="button" className="btn !min-h-[60px]" onClick={byHand}>By hand</button>
        <button type="button" className="btn btn-main btn-big" disabled={!ready || draft.isPending} onClick={() => draft.mutate()}>{draft.isPending ? "Sending" : "Get estimate"}</button>
      </div>
    </main>
  );
}

function QuickList({ title, rows, empty, loading, disabled, onLog }: {
  title: string; rows: { id: string; title: string; kcal: number; path: string }[]; empty: string; loading: boolean; disabled: boolean; onLog: (path: string) => void;
}) {
  return (
    <section className="pad pt-8">
      <h2 className="h2">{title}</h2>
      {loading ? <div className="skeleton h-14 mt-3" /> : rows.length === 0 ? <p className="text-dim pt-2">{empty}</p> : (
        <div className="rows mt-1">
          {rows.map((r) => (
            <div key={r.id} className="row">
              <span className="flex-1 min-w-0"><span className="block font-semibold clamp">{r.title}</span><span className="text-[14px] text-dim num">{whole(r.kcal)} kcal</span></span>
              <button type="button" className="btn !min-h-11 !px-3.5" disabled={disabled} onClick={() => onLog(r.path)} aria-label={`Log ${r.title}`}><PlusIcon size={18} />Log</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
