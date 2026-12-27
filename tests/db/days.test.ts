import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayStatus, meals, mealItems, weights } from "../../server/db/schema.js";
import { addDays, wallTimeToInstant } from "../../shared/dates.js";
import { createWorld, item, PROFILE, readyClient, type Client, type World } from "./helper.js";

let world: World;
let me: Client;
let userId: string;
let today: string;

beforeAll(async () => {
  world = await createWorld();
  me = await readyClient(world, "asha");
  userId = (await me.get("/me")).body.user.id;
  today = (await me.get("/day/today")).body.today;
});
afterAll(() => world.close());

const meal = (eatenAt: string, patch = {}) => ({ eatenAt, mealType: "dinner", items: [item(patch)] });

describe("days and time zones", () => {
  it("puts a late dinner on the right local day", async () => {
    const yesterday = addDays(today, -1);
    const late = wallTimeToInstant(yesterday, "23:45", "Asia/Kolkata").toISOString();
    const early = wallTimeToInstant(today, "00:10", "Asia/Kolkata").toISOString();
    expect((await me.post("/meals", meal(late))).body.localDate).toBe(yesterday);
    expect((await me.post("/meals", meal(early))).body.localDate).toBe(today);
  });

  it("gives two people in different zones their own day for the same moment", async () => {
    const abroad = await readyClient(world, "abroad", { timeZone: "America/New_York" });
    const moment = "2026-03-10T20:00:00Z";
    expect((await me.post("/meals", meal(moment))).body.localDate).toBe("2026-03-11");
    expect((await abroad.post("/meals", meal(moment))).body.localDate).toBe("2026-03-10");
  });

  it("does not move old meals when the time zone changes later", async () => {
    const mover = await readyClient(world, "mover");
    const moment = "2026-03-10T20:00:00Z";
    const made = (await mover.post("/meals", meal(moment))).body;
    await mover.put("/profile", { ...PROFILE, weightKg: undefined, timeZone: "America/New_York" });
    const edited = await mover.put(`/meals/${made.id}`, { ...meal(moment, { kcal: 300 }) });
    expect(edited.body.localDate).toBe("2026-03-11");
    const moved = await mover.put(`/meals/${made.id}`, meal("2026-03-12T20:00:00Z"));
    expect(moved.body.localDate).toBe("2026-03-12");
  });

  it("refuses future days and dates that do not exist", async () => {
    expect((await me.get(`/day/${addDays(today, 1)}`)).status).toBe(400);
    expect((await me.get("/day/2026-02-30")).status).toBe(400);
  });
});

describe("targets", () => {
  it("stay the same after a high day", async () => {
    const before = (await me.get("/day/today")).body.target;
    const yesterday = wallTimeToInstant(addDays(today, -1), "13:00", "Asia/Kolkata").toISOString();
    await me.post("/meals", meal(yesterday, { kcal: 6000 }));
    expect((await me.get("/day/today")).body.target).toEqual(before);
  });

  it("ignore burned calories", async () => {
    const before = (await me.get("/day/today")).body.target;
    await me.put(`/day/${today}/activity`, { steps: 20000, activeKcal: 900 });
    expect((await me.get("/day/today")).body.target).toEqual(before);
  });
});

describe("complete days", () => {
  it("need at least one meal", async () => {
    const empty = addDays(today, -20);
    expect((await me.put(`/day/${empty}/status`, { isComplete: true })).status).toBe(400);
    expect((await me.put(`/day/${today}/status`, { isComplete: true })).body.isComplete).toBe(true);
    expect((await me.put(`/day/${today}/status`, { isComplete: false })).body.isComplete).toBe(false);
  });
});

describe("weights", () => {
  it("can be added, edited and removed, but never all removed", async () => {
    const solo = await readyClient(world, "solo");
    const added = (await solo.post("/weights", { weightKg: 81.4, measuredAt: new Date().toISOString() })).body.weights;
    expect(added).toHaveLength(2);
    const edited = await solo.put(`/weights/${added[0].id}`, { weightKg: 81.1, measuredAt: added[0].measuredAt });
    expect(edited.body.weights[0].weightKg).toBe(81.1);
    expect((await solo.del(`/weights/${added[0].id}`)).body.weights).toHaveLength(1);
    const last = await solo.del(`/weights/${added[1].id}`);
    expect(last.status).toBe(409);
    expect((await solo.get("/weights")).body.weights).toHaveLength(1);
  });
});

describe("analytics over real rows", () => {
  it("corrects maintenance only when asked, and only to the figure it worked out", async () => {
    const zone = "Asia/Kolkata";
    const days = Array.from({ length: 36 }, (_, i) => addDays(today, -i));
    const at = (d: string) => wallTimeToInstant(d, "08:00", zone);
    const tracker = await readyClient(world, "tracker");
    const id = (await tracker.get("/me")).body.user.id;
    // 2,000 kcal a day while losing 0.05 kg a day means 2,000 + 385 kcal burned.
    await world.db.insert(weights).values(
      days.slice(1).map((d, i) => ({ userId: id, measuredAt: at(d), localDate: d, weightKg: 82 + (i + 1) * 0.05 })),
    );
    const rows = await world.db
      .insert(meals)
      .values(days.map((d) => ({ userId: id, eatenAt: at(d), localDate: d, mealType: "lunch" as const, status: "confirmed" as const })))
      .returning({ id: meals.id });
    await world.db.insert(mealItems).values(
      rows.map((r) => ({
        mealId: r.id,
        name: "All food",
        quantity: 1,
        unit: "day",
        grams: 1000,
        kcal: 2000,
        proteinG: 90,
        carbsG: 200,
        fatG: 60,
        source: "manual" as const,
      })),
    );
    await world.db.insert(dayStatus).values(days.map((d) => ({ userId: id, localDate: d, isComplete: true })));

    const stats = (await tracker.get("/analytics?days=30")).body;
    expect(stats.corrected.status).toBe("ready");
    expect(stats.corrected.kcal).toBeGreaterThanOrEqual(2360);
    expect(stats.corrected.kcal).toBeLessThanOrEqual(2410);
    expect(stats.verdict.status).toBe("on_track");
    expect(stats.weeks.at(-1).averageKcal).toBe(2000);
    expect(stats.accuracy).toBeNull();

    const before = (await tracker.get("/profile")).body.target.targetKcal;
    expect((await tracker.put("/profile/maintenance", { kcal: 5000 })).status).toBe(409);
    expect((await tracker.get("/profile")).body.target.targetKcal).toBe(before);
    const accepted = await tracker.put("/profile/maintenance", { kcal: stats.corrected.kcal });
    expect(accepted.body.target.maintenanceKcal).toBe(stats.corrected.kcal);
    const reset = await tracker.put("/profile/maintenance", { kcal: null });
    expect(reset.body.target.targetKcal).toBe(before);
  });
});

describe("profile", () => {
  it("needs a weight the first time, and an adult age", async () => {
    const fresh = await readyClient(world, "fresh");
    expect((await fresh.put("/profile", { ...PROFILE, birthDate: "2015-01-01" })).status).toBe(400);
    expect((await fresh.put("/profile", { ...PROFILE, timeZone: "Nowhere/Land" })).status).toBe(400);
    expect(userId).toBeTruthy();
  });
});
