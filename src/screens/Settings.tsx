import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, Route, Routes } from "react-router";
import { MEAL_TIMES, MEAL_TYPES } from "../../shared/api.js";
import type { FoodDto, FoodInput, SavedMealDto, SyncTokenDto, UnitDto } from "../../shared/api.js";
import { FoodPicker } from "../components/FoodPicker.js";
import { NextIcon, PlusIcon } from "../components/Icons.js";
import { ProfileForm, type ProfileValues } from "../components/ProfileForm.js";
import { DeleteButton, Field, FormError, Header, Loading, NumberInput, Problem, Segments, Sheet, toast } from "../components/ui.js";
import { api } from "../lib/api.js";
import { clock, MEAL_LABELS, one, whole } from "../lib/format.js";
import { useMe, useProfile, useRefresh, useSaved, useSyncToken, useUnits } from "../lib/queries.js";
import { currentDevice, enableReminders, forgetDevice } from "../lib/push.js";
import { getTheme, setTheme, type Theme } from "../lib/theme.js";

export default function Settings() {
  return (
    <div className="pb-[calc(var(--bottom)+32px)]">
      <Routes>
        <Route index element={<Menu />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="regulars" element={<Regulars />} />
        <Route path="units" element={<Units />} />
        <Route path="foods" element={<Foods />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="sync" element={<Sync />} />
        <Route path="export" element={<Export />} />
        <Route path="*" element={<Navigate to="/settings" replace />} />
      </Routes>
    </div>
  );
}

const LINKS = [
  ["profile", "Profile and goal", "Height, pace, target, time zone"],
  ["regulars", "Regular meals", "Meals you log in one tap"],
  ["units", "My units", "Your katori, your glass"],
  ["foods", "Foods", "Add your own, or fix one"],
  ["reminders", "Meal reminders", "Four a day, at your meal times"],
  ["sync", "iPhone sync", "Steps and workouts from Health"],
  ["export", "Export my data", "JSON or CSV"],
] as const;

function Menu() {
  const me = useMe();
  const client = useQueryClient();
  const [theme, setLocal] = useState<Theme>(getTheme());
  const logout = useMutation({ mutationFn: async () => { await forgetDevice().catch(() => undefined); return api.post("/auth/logout"); }, onSuccess: () => { client.clear(); client.setQueryData(["me"], null); } });
  return (
    <main>
      <Header title="Settings" back="/"><p className="text-board-dim mt-1">{me.data?.user.name}, {me.data?.user.email}</p></Header>
      <nav className="pad rows pt-2" aria-label="Settings">
        {LINKS.map(([to, title, text]) => (
          <Link key={to} to={`/settings/${to}`} className="row no-underline text-ink">
            <span className="flex-1"><span className="block font-semibold">{title}</span><span className="block text-[14px] text-dim">{text}</span></span><span className="text-faint"><NextIcon size={20} /></span>
          </Link>
        ))}
      </nav>
      <div className="pad pt-6 grid gap-6">
        <div><p className="text-[14px] text-dim">Look</p>
          <Segments label="Look" value={theme} onChange={(t) => { setTheme(t); setLocal(t); }} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "Match iPhone" }]} /></div>
        <FormError error={logout.error} />
        <button type="button" className="btn" disabled={logout.isPending} onClick={() => logout.mutate()}>Log out</button>
      </div>
    </main>
  );
}

function ProfilePage() {
  const profile = useProfile();
  const refresh = useRefresh();
  const save = useMutation({ mutationFn: (v: ProfileValues) => api.put("/profile", v), onSuccess: async () => { await refresh(); toast("Profile saved"); } });
  return (
    <main>
      <Header title="Profile and goal" back="/settings" />
      {profile.isError ? <Problem error={profile.error} retry={() => void profile.refetch()} /> : !profile.data ? <Loading /> : (
        <div className="pad pt-6"><ProfileForm start={profile.data.profile} weightKg={profile.data.weightKg} maintenance={profile.data.profile.acceptedMaintenanceKcal}
          busy={save.isPending} error={save.error} submitLabel="Save" onSubmit={(v) => save.mutate(v)} /></div>
      )}
    </main>
  );
}

function Regulars() {
  const saved = useSaved();
  const [editing, setEditing] = useState<SavedMealDto | null>(null);
  return (
    <main>
      <Header title="Regular meals" back="/settings" />
      {saved.isError ? <Problem error={saved.error} retry={() => void saved.refetch()} /> : saved.isPending ? <Loading /> : (
        <div className="pad rows pt-2">
          {saved.data.length === 0 && <p className="text-dim py-4">Open any saved meal and choose "Save as a regular".</p>}
          {saved.data.map((m) => <button type="button" key={m.id} className="row" onClick={() => setEditing(m)}><span className="flex-1 min-w-0 font-semibold clamp">{m.name}</span><span className="sign num text-[24px]">{whole(m.totals.kcal)}</span></button>)}
        </div>
      )}
      <Sheet open={editing !== null} title="Regular meal" onClose={() => setEditing(null)}>{editing && <RegularForm meal={editing} done={() => setEditing(null)} />}</Sheet>
    </main>
  );
}

function RegularForm({ meal, done }: { meal: SavedMealDto; done: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState(meal.name);
  const after = { onSuccess: async () => { await client.invalidateQueries({ queryKey: ["saved"] }); done(); } };
  const save = useMutation({ mutationFn: () => api.put(`/saved-meals/${meal.id}`, { name }), ...after });
  const remove = useMutation({ mutationFn: () => api.del(`/saved-meals/${meal.id}`), ...after });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-dim">{meal.items.map((i) => `${one(i.quantity)} ${i.unit} ${i.name}`).join(", ")}</p>
      <Field label="Name"><input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <FormError error={save.error ?? remove.error} />
      <button className="btn btn-main" disabled={save.isPending}>Save</button>
      <DeleteButton what="regular" busy={remove.isPending} onDelete={() => remove.mutate()} />
    </form>
  );
}

function Units() {
  const units = useUnits();
  const [editing, setEditing] = useState<UnitDto | "new" | null>(null);
  return (
    <main>
      <Header title="My units" back="/settings"><p className="text-board-dim mt-1">The AI uses these sizes for your meals.</p></Header>
      {units.isError ? <Problem error={units.error} retry={() => void units.refetch()} /> : units.isPending ? <Loading /> : (
        <div className="pad rows pt-2">
          {units.data.map((u) => <button type="button" key={u.id} className="row" onClick={() => setEditing(u)}><span className="flex-1 font-semibold">{u.name}</span><span className="sign num text-[24px]">{one(u.amount)} {u.measure}</span></button>)}
          <button type="button" className="row text-lime-text font-semibold" onClick={() => setEditing("new")}><PlusIcon size={20} />Add a unit</button>
        </div>
      )}
      <Sheet open={editing !== null} title="Unit" onClose={() => setEditing(null)}><UnitForm unit={editing === "new" ? null : editing} done={() => setEditing(null)} /></Sheet>
    </main>
  );
}

function UnitForm({ unit, done }: { unit: UnitDto | null; done: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState(unit?.name ?? "");
  const [amount, setAmount] = useState<number | null>(unit?.amount ?? null);
  const [measure, setMeasure] = useState<"g" | "ml">(unit?.measure ?? "ml");
  const after = { onSuccess: async () => { await client.invalidateQueries({ queryKey: ["units"] }); done(); } };
  const save = useMutation({ mutationFn: () => api.post("/units", { name, amount, measure }), ...after });
  const remove = useMutation({ mutationFn: () => api.del(`/units/${unit?.id}`), ...after });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name"><input className="input" required maxLength={40} readOnly={unit !== null} placeholder="my katori" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3 items-end">
        <Field label="Size"><NumberInput required value={amount} onChange={setAmount} placeholder="150" /></Field>
        <Segments label="Measure" value={measure} onChange={setMeasure} options={[{ value: "ml", label: "ml" }, { value: "g", label: "grams" }]} />
      </div>
      <FormError error={save.error ?? remove.error} />
      <button className="btn btn-main" disabled={!amount || save.isPending}>Save</button>
      {unit && <DeleteButton what="unit" busy={remove.isPending} onDelete={() => remove.mutate()} />}
    </form>
  );
}

function Foods() {
  const [editing, setEditing] = useState<FoodDto | "new" | null>(null);
  return (
    <main>
      <Header title="Foods" back="/settings" action={<button type="button" className="icon-btn -mr-2.5" aria-label="Add a food" onClick={() => setEditing("new")}><PlusIcon /></button>} />
      <div className="pad pt-5"><FoodPicker onPick={setEditing} /></div>
      <Sheet open={editing !== null} title={editing === "new" ? "New food" : "Edit food"} onClose={() => setEditing(null)}><FoodForm food={editing === "new" ? null : editing} done={() => setEditing(null)} /></Sheet>
    </main>
  );
}

function FoodForm({ food, done }: { food: FoodDto | null; done: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState(food?.name ?? "");
  const [aliases, setAliases] = useState(food?.aliases.join(", ") ?? "");
  const [n, setN] = useState({ kcalPer100g: food?.kcalPer100g ?? null, proteinPer100g: food?.proteinPer100g ?? null, carbsPer100g: food?.carbsPer100g ?? null, fatPer100g: food?.fatPer100g ?? null, gramsPerUnit: food?.gramsPerUnit ?? null } as Record<"kcalPer100g" | "proteinPer100g" | "carbsPer100g" | "fatPer100g" | "gramsPerUnit", number | null>);
  const [unit, setUnit] = useState(food?.defaultUnit ?? "katori");
  const [note, setNote] = useState(food?.isOwn ? food.sourceNote : "");
  const after = { onSuccess: async () => { await client.invalidateQueries({ queryKey: ["foods"] }); done(); } };
  const ready = name.trim() && unit.trim() && n.kcalPer100g !== null && n.gramsPerUnit;
  const save = useMutation({
    mutationFn: () => {
      const body: FoodInput = {
        name, aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean), defaultUnit: unit, sourceNote: note, kcalPer100g: n.kcalPer100g ?? 0,
        proteinPer100g: n.proteinPer100g ?? 0, carbsPer100g: n.carbsPer100g ?? 0, fatPer100g: n.fatPer100g ?? 0, gramsPerUnit: n.gramsPerUnit ?? 100,
      };
      return food ? api.put(`/foods/${food.id}`, body) : api.post("/foods", body);
    }, ...after,
  });
  const remove = useMutation({ mutationFn: () => api.del(`/foods/${food?.id}`), ...after });
  const num = (key: keyof typeof n, label: string) => <Field label={label}><NumberInput value={n[key]} onChange={(v) => setN((old) => ({ ...old, [key]: v }))} /></Field>;
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {food && <p className="text-[14px] text-dim">Source: {food.dataSource}. {food.isOwn ? "" : `${food.sourceNote}. Saving makes your own copy.`}</p>}
      <Field label="Name"><input className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Other names, with commas"><input className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        {num("kcalPer100g", "Kcal per 100 g")}{num("proteinPer100g", "Protein per 100 g")}{num("carbsPer100g", "Carbs per 100 g")}{num("fatPer100g", "Fat per 100 g")}
        <Field label="Usual unit"><input className="input" required maxLength={40} value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>{num("gramsPerUnit", "Grams in one unit")}
      </div>
      <Field label="Where the numbers are from"><input className="input" maxLength={300} placeholder="Pack label" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <FormError error={save.error ?? remove.error} />
      <button className="btn btn-main" disabled={!ready || save.isPending}>Save</button>
      {food?.isOwn && <DeleteButton what="food" busy={remove.isPending} onDelete={() => remove.mutate()} />}
    </form>
  );
}

const moment = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Reminders() {
  const profile = useProfile();
  const client = useQueryClient();
  const device = useQuery({ queryKey: ["reminders"], queryFn: currentDevice, staleTime: 0, gcTime: 0 });
  const key = useQuery({ queryKey: ["push-key"], staleTime: Infinity, queryFn: () => api.get<{ publicKey: string }>("/push/key") });
  const after = { onSettled: () => client.invalidateQueries({ queryKey: ["reminders"] }) };
  const toggle = useMutation({ mutationFn: (on: boolean) => (on ? enableReminders(key.data?.publicKey ?? "") : forgetDevice()), ...after });
  const test = useMutation({ mutationFn: () => api.post("/push/test", { endpoint: device.data?.endpoint }), onSuccess: () => toast("Sent. It should arrive in a moment.") });
  const state = device.data?.state;
  const on = state === "on";
  const ready = key.isSuccess && (on || state === "off");
  return (
    <main>
      <Header title="Meal reminders" back="/settings" />
      {key.isError ? <Problem error={key.error} retry={() => void key.refetch()} /> : device.isPending ? <Loading /> : (
        <div className="pad pt-6 grid gap-5">
          <button type="button" role="switch" aria-checked={on} className="row border-y border-line" disabled={!ready || toggle.isPending} onClick={() => toggle.mutate(!on)}>
            <span className="flex-1"><span className="block font-semibold">Remind me on this phone</span><span className="block text-[14px] text-dim">{toggle.isPending ? "One moment" : on ? "On" : "Off"}</span></span>
            <span className="switch" aria-hidden="true" />
          </button>
          {state === "install" && <p className="border-l-4 border-warm pl-4">Add KalPulse to your Home Screen first: in Safari, tap Share, then Add to Home Screen. Open it from the new icon and come back here.</p>}
          {state === "blocked" && <p className="border-l-4 border-warm pl-4">Notifications are blocked for KalPulse. Turn them on in iPhone Settings, under Notifications, then come back.</p>}
          {state === "unsupported" && <p className="border-l-4 border-warm pl-4">This browser cannot receive reminders.</p>}
          <div>
            <h2 className="h2">Times</h2>
            <div className="rows mt-1">
              {[...MEAL_TYPES].sort((a, b) => MEAL_TIMES[a].localeCompare(MEAL_TIMES[b])).map((t) => <div key={t} className="row"><span className="flex-1">{MEAL_LABELS[t]}</span><span className="sign num text-[22px]">{clock(MEAL_TIMES[t])}</span></div>)}
            </div>
            <p className="text-dim text-[14px] mt-3">{profile.data ? `In your time zone, ${profile.data.profile.timeZone.replaceAll("_", " ")}. ` : ""}They can arrive up to half an hour late, or later on a busy day. No reminder comes for a meal you already logged.</p>
          </div>
          <FormError error={toggle.error ?? test.error} />
          {on && <button type="button" className="btn" disabled={test.isPending} onClick={() => test.mutate()}>Send a test</button>}
        </div>
      )}
    </main>
  );
}

function Sync() {
  const client = useQueryClient();
  const sync = useSyncToken();
  const [token, setToken] = useState("");
  const create = useMutation({ mutationFn: () => api.post<SyncTokenDto & { token: string }>("/sync-token", { label: "iPhone" }), onSuccess: ({ token: t, active }) => { setToken(t); client.setQueryData(["sync"], { active }); } });
  const revoke = useMutation({ mutationFn: () => api.del<SyncTokenDto>("/sync-token"), onSuccess: (d) => { setToken(""); client.setQueryData(["sync"], d); } });
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast("Copied"); } catch { toast("Press and hold to copy"); } };
  const url = `${window.location.origin}/api/health/sync`;
  return (
    <main>
      <Header title="iPhone sync" back="/settings" />
      {sync.isError ? <Problem error={sync.error} retry={() => void sync.refetch()} /> : sync.isPending ? <Loading /> : (
        <div className="pad pt-6 grid gap-5">
          <p>Apple only lets the Shortcuts app read Health, so a shortcut sends your steps here once a day.</p>
          <a className="btn" href="https://github.com/gupta-saransh/KalPulse/blob/main/docs/ios-shortcut.md" target="_blank" rel="noreferrer">Open the step by step guide</a>
          <div className="border-y border-line py-4"><p className="font-semibold">{sync.data.active ? (sync.data.active.lastUsedAt ? `Last sync ${moment(sync.data.active.lastUsedAt)}` : "Waiting for the first sync") : "Not set up"}</p>
            {sync.data.active && <p className="text-[14px] text-dim">Token made {moment(sync.data.active.createdAt)}</p>}</div>
          <Field label="Address for the shortcut"><input className="input" readOnly value={url} onFocus={(e) => e.target.select()} /></Field>
          <button type="button" className="btn" onClick={() => void copy(url)}>Copy address</button>
          {token && (
            <div className="border-l-4 border-lime pl-4"><p className="font-semibold">Your token. It is shown only now.</p><p className="break-all select-all my-2 text-[15px]">{token}</p><button type="button" className="btn" onClick={() => void copy(token)}>Copy token</button></div>
          )}
          <FormError error={create.error ?? revoke.error} />
          {!token && <button type="button" className="btn btn-main" disabled={create.isPending} onClick={() => create.mutate()}>{sync.data.active ? "Replace the token" : "Create a token"}</button>}
          {sync.data.active && <button type="button" className="btn" disabled={revoke.isPending} onClick={() => revoke.mutate()}>Turn sync off</button>}
        </div>
      )}
    </main>
  );
}

const FILES = { json: ["kalpulse.json"], csv: ["meals.csv", "weights.csv", "activity.csv", "workouts.csv"] };

function Export() {
  const get = useMutation({
    mutationFn: async (kind: keyof typeof FILES) => {
      const files = await Promise.all(FILES[kind].map(async (name) => { const blob = await api.blob(`/export/${name}`); return new File([blob], name, { type: blob.type.split(";")[0] }); }));
      // An installed iPhone app has no download folder, so the share sheet comes first.
      if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files })) {
        try { await navigator.share({ files }); return; } catch (error) { if ((error as Error).name === "AbortError") return; }
      }
      for (const file of files) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      }
    },
  });
  return (
    <main>
      <Header title="Export my data" back="/settings" />
      <div className="pad pt-6 grid gap-4">
        <p>JSON has everything except photos. CSV gives four files for a spreadsheet: meals, weights, activity and workouts.</p>
        <FormError error={get.error} />
        <button type="button" className="btn btn-main" disabled={get.isPending} onClick={() => get.mutate("json")}>Export JSON</button>
        <button type="button" className="btn" disabled={get.isPending} onClick={() => get.mutate("csv")}>Export CSV</button>
      </div>
    </main>
  );
}
