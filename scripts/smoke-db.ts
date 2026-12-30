import { count } from "drizzle-orm";
import type { AiMeal } from "../server/ai/analyse-meal.js";
import { createApp } from "../server/app.js";
import { createDb, type Db } from "../server/db/client.js";
import { foods, meals, users } from "../server/db/schema.js";
import { hashPassword } from "../server/lib/password.js";
import type { PhotoStore } from "../server/lib/photos.js";
import { cleanUp } from "../server/services/cleanup.js";
import { sendReminders } from "../server/services/reminders.js";
import { MAX_ACCOUNTS } from "../shared/api.js";
import { loadEnv } from "./lib/env.js";

/**
 * Runs the whole app against the real database inside one transaction, then
 * rolls it back. Nothing it writes is kept.
 */
class RollBack extends Error {}
loadEnv();
const db = createDb(process.env.DATABASE_URL ?? "", 1);
const totals = async () => {
  const n = async (t: typeof users | typeof meals | typeof foods) => Number((await db.select({ n: count() }).from(t))[0]?.n);
  return { users: await n(users), meals: await n(meals), foods: await n(foods) };
};
const before = await totals();
const full = before.users >= MAX_ACCOUNTS;
let failed = 0;

try {
  await db.transaction(async (tx) => {
    const files = new Map<string, Uint8Array>();
    const photos: PhotoStore = {
      put: async (_u, b) => (files.set("smoke.jpg", b), "smoke.jpg"),
      putAt: async (p, b) => void files.set(p, b),
      get: async (p) => files.get(p) ?? null,
      remove: async (p) => void files.delete(p),
    };
    const ai: AiMeal = {
      items: [{ name: "Boiled rice", quantity: 1, unit: "bowl", grams: 150, kcal: 180, protein_g: 4, carbs_g: 39, fat_g: 0.5, confidence: "high", assumption: null }],
      question: null,
      note: null,
    };
    const inside = tx as unknown as Db;
    const app = createApp(() => ({
      db: inside, photos, aiAvailable: () => true, aiDailyLimit: 1,
      push: async () => "sent" as const,
      analyse: async () => ({ meal: ai, model: "smoke", usage: { inputTokens: 0, outputTokens: 0, webSearches: 0 } }),
    }));
    let cookie = "";
    const call = async (method: string, path: string, body: unknown, want: number, extra: Record<string, string> = {}) => {
      const started = Date.now();
      const res = await app.request(`http://smoke.test/api${path}`, {
        method,
        headers: { host: "smoke.test", origin: "http://smoke.test", cookie, ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...extra },
        body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      });
      cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
      const text = await res.text();
      const ok = res.status === want;
      if (!ok) failed += 1;
      console.log(`${ok ? "ok  " : "FAIL"} ${method} ${path.slice(0, 40)} ${res.status} (${Date.now() - started} ms)${ok ? "" : ` ${text.slice(0, 160)}`}`);
      // Any reply can come back here. A failed one was already counted.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : {}) as any;
    };
    const now = new Date().toISOString();
    const login = { email: `smoke-${Date.now()}@example.com`, password: "smoke test password", name: "Smoke" };
    await call("POST", "/auth/register", login, full ? 403 : 201);
    // With both accounts taken, the test user is added directly. It is rolled back too.
    if (full) await tx.insert(users).values({ email: login.email, name: login.name, passwordHash: await hashPassword(login.password) });
    await call("POST", "/auth/login", login, 200);
    await call("PUT", "/profile", { heightCm: 170, birthDate: "1995-01-01", sexForFormula: "male", activityLevel: "light", goalWeightKg: 70, targetPaceKgPerWeek: 0.4, calorieTargetOverride: null, timeZone: "Asia/Kolkata", weightKg: 80 }, 200);
    const form = new FormData();
    form.set("eatenAt", now);
    form.set("mealType", "lunch");
    form.set("description", "rice");
    form.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg"));
    const draft = await call("POST", "/meals/drafts", form, 201);
    const seen = await call("POST", `/meals/${draft.id}/analyse`, {}, 200);
    console.log("     matched:", seen.meal?.items?.[0]?.source, seen.meal?.items?.[0]?.kcal, "kcal");
    await call("POST", `/meals/${draft.id}/analyse`, {}, 429);
    await call("PUT", `/meals/${draft.id}`, { eatenAt: draft.eatenAt, mealType: "lunch", description: "rice", items: seen.meal?.items }, 200);
    const day = await call("GET", "/day/today", null, 200);
    await call("PUT", `/day/${day.today}/status`, { isComplete: true }, 200);
    await call("PUT", `/day/${day.today}/activity`, { steps: 5000, activeKcal: null }, 200);
    await call("PUT", `/day/${day.today}/activity`, { steps: null, activeKcal: null }, 200);
    const { token } = await call("POST", "/sync-token", { label: "iPhone" }, 201);
    const sync = { time_zone: "Asia/Kolkata", days: [{ date: day.today, steps: 7000 }], workouts: [{ started_at: now, type: "Run", duration_min: 20 }] };
    for (let i = 0; i < 2; i++) await call("POST", "/health/sync", sync, 200, { authorization: `Bearer ${token}` });
    const after = await call("GET", "/day/today", null, 200);
    if (after.activity?.steps !== 7000 || after.workouts?.length !== 1) failed += 1;
    await call("GET", "/foods?q=poha", null, 200);
    const food = (await call("GET", "/foods?q=dal", null, 200))[0];
    if (food) await call("PUT", `/foods/${food.id}`, food, 201);
    await call("POST", "/units", { name: "my katori", amount: 150, measure: "ml" }, 201);
    await call("POST", "/units", { name: "my katori", amount: 160, measure: "ml" }, 201);
    const saved = await call("POST", "/saved-meals", { mealId: draft.id, name: "Rice" }, 201);
    await call("POST", `/saved-meals/${saved.id}/log`, { eatenAt: now, mealType: "dinner" }, 201);
    await call("GET", "/meals/recent", null, 200);
    await call("POST", "/weights", { weightKg: 79.8, measuredAt: now }, 201);
    await call("GET", "/analytics?days=30", null, 200);
    await call("GET", "/export/kalpulse.json", null, 200);
    await call("DELETE", `/meals/${draft.id}`, null, 200);
    await cleanUp(inside, photos);
    const device = { endpoint: "https://web.push.apple.com/smoke", keys: { p256dh: "k", auth: "a" } };
    await call("GET", "/push/key", null, 200);
    await call("POST", "/push/devices", device, 201);
    await call("POST", "/push/test", device, 200);
    // 08:35 in Kolkata, on a day with no meals.
    const { sent } = await sendReminders(inside, async () => "sent", "https://smoke.test", new Date("2020-01-01T03:05:00Z"));
    if (sent !== 1) failed += 1;
    console.log(`${sent === 1 ? "ok  " : "FAIL"} reminder sent to ${sent}`);
    await call("POST", "/auth/logout", null, 200);
    await call("GET", "/me", null, 401);
    throw new RollBack();
  });
} catch (error) {
  if (!(error instanceof RollBack)) {
    failed += 1;
    console.error("Stopped:", ((error as { cause?: Error }).cause ?? (error as Error)).message);
  }
}
const after = await totals();
const clean = JSON.stringify(after) === JSON.stringify(before);
console.log(failed ? `${failed} problems` : "Everything works on this database.", clean ? "Nothing was left behind." : "ROW COUNTS CHANGED", JSON.stringify(after));
await db.$client.end();
process.exit(failed || !clean ? 1 : 0);
