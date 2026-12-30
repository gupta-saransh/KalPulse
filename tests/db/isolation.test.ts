import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { foods } from "../../server/db/schema.js";
import { aiMeal, createWorld, item, PROFILE, readyClient, type Client, type World } from "./helper.js";

/** Neither person may read or change anything that belongs to the other. */
let world: World;
let asha: Client;
let ravi: Client;
const now = new Date().toISOString();
const mealBody = (name: string) => ({ eatenAt: now, mealType: "lunch", description: name, items: [item({ name })] });

beforeAll(async () => {
  world = await createWorld();
  [asha, ravi] = await Promise.all([
    readyClient(world, "asha", { sexForFormula: "female", weightKg: 68, goalWeightKg: 60 }),
    readyClient(world, "ravi"),
  ]);
});
afterAll(() => world.close());

const food = {
  name: "Asha secret chutney",
  aliases: [],
  kcalPer100g: 100,
  proteinPer100g: 1,
  carbsPer100g: 1,
  fatPer100g: 1,
  defaultUnit: "tbsp",
  gramsPerUnit: 15,
};

describe("separation between the two users", () => {
  it("meals and photos", async () => {
    const draft = (await asha.draft({ photo: true, description: "Asha lunch" })).body;
    const saved = (await asha.put(`/meals/${draft.id}`, mealBody("Asha lunch"))).body;
    const path = `/meals/${saved.id}`;
    expect((await asha.get(`${path}/photo`)).status).toBe(200);

    expect((await ravi.get(path)).status).toBe(404);
    expect((await ravi.get(`${path}/photo`)).status).toBe(404);
    expect((await ravi.put(path, mealBody("changed"))).status).toBe(404);
    expect((await ravi.post(`${path}/repeat`, { eatenAt: now, mealType: "lunch" })).status).toBe(404);
    expect((await ravi.post(`${path}/analyse`, {})).status).toBe(404);
    expect((await ravi.post("/saved-meals", { mealId: saved.id, name: "Mine" })).status).toBe(404);
    expect((await ravi.del(path)).status).toBe(404);
    expect((await ravi.get("/meals/recent")).body).toEqual([]);

    const mine = (await asha.get(path)).body;
    expect(mine.description).toBe("Asha lunch");
    expect(mine.hasPhoto).toBe(true);
  });

  it("reminders on a phone", async () => {
    const device = { endpoint: "https://web.push.apple.com/asha", keys: { p256dh: "k", auth: "a" } };
    expect((await asha.post("/push/devices", device)).status).toBe(201);
    await ravi.post("/push/devices/remove", { endpoint: device.endpoint });
    expect((await ravi.post("/push/test", { endpoint: device.endpoint })).status).toBe(502);
    expect(world.push.sent).toHaveLength(0);
    expect((await asha.post("/push/test", { endpoint: device.endpoint })).status).toBe(200);
  });

  it("corrections sent to the AI", async () => {
    let seen: unknown;
    world.ai.reply = async (input) => {
      seen = input.corrections;
      return { meal: aiMeal(), model: "m", usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 } };
    };
    const first = (await asha.draft({ description: "dal" })).body;
    const estimate = (await asha.post(`/meals/${first.id}/analyse`)).body.meal;
    const fixed = { ...mealBody("dal"), items: [{ ...item({ name: "Test dal", unit: "katori", quantity: 2, grams: 400, kcal: 440 }), id: estimate.items[0].id }] };
    await asha.put(`/meals/${first.id}`, fixed);
    for (const [client, expected] of [[ravi, []], [asha, [{ name: "Test dal", unit: "katori", gramsPerUnit: 200, kcalPerUnit: 220 }]]] as const) {
      const draft = (await client.draft({ description: "dal" })).body;
      await client.post(`/meals/${draft.id}/analyse`);
      expect(seen).toEqual(expected);
      await client.del(`/meals/${draft.id}`);
    }
    await asha.del(`/meals/${first.id}`);
  });

  it("drafts and day totals", async () => {
    await asha.draft({ description: "Asha draft" });
    const day = (await ravi.get("/day/today")).body;
    expect(day.meals).toEqual([]);
    expect(day.drafts).toEqual([]);
    expect(day.totals.kcal).toBe(0);
    expect(day.streak.current).toBe(0);
  });

  it("items cannot be taken from someone else's meal", async () => {
    const hers = (await asha.post("/meals", mealBody("Asha snack"))).body;
    const his = (await ravi.post("/meals", { ...mealBody("Ravi"), items: [item({ id: hers.items[0].id })] })).body;
    expect(his.items[0].id).not.toBe(hers.items[0].id);
    expect((await asha.get(`/meals/${hers.id}`)).body.items).toHaveLength(1);
    await ravi.del(`/meals/${his.id}`);
  });

  it("saved meals", async () => {
    const meal = (await asha.post("/meals", mealBody("Asha usual"))).body;
    const saved = (await asha.post("/saved-meals", { mealId: meal.id, name: "Asha usual" })).body;
    expect((await ravi.get("/saved-meals")).body).toEqual([]);
    expect((await ravi.put(`/saved-meals/${saved.id}`, { name: "taken" })).status).toBe(404);
    expect((await ravi.post(`/saved-meals/${saved.id}/log`, { eatenAt: now, mealType: "lunch" })).status).toBe(404);
    expect((await ravi.del(`/saved-meals/${saved.id}`)).status).toBe(404);
    expect((await asha.get("/saved-meals")).body[0].name).toBe("Asha usual");
  });

  it("own foods, and links to them", async () => {
    const hers = (await asha.post("/foods", food)).body;
    expect((await ravi.get("/foods?q=secret")).body).toEqual([]);
    expect((await ravi.get("/foods")).body).toEqual([]);
    expect((await ravi.put(`/foods/${hers.id}`, food)).status).toBe(404);
    expect((await ravi.del(`/foods/${hers.id}`)).status).toBe(404);
    const linked = await ravi.post("/meals", {
      ...mealBody("Link"),
      items: [item({ foodId: hers.id, source: "food_table" })],
    });
    expect(linked.body.items[0].foodId).toBeNull();
    expect(linked.body.items[0].source).toBe("manual");
    await ravi.del(`/meals/${linked.body.id}`);
  });

  it("an edit to a shared food stays with the person who made it", async () => {
    const [shared] = await world.db
      .insert(foods)
      .values({ ...food, name: "Shared poha", dataSource: "Test source" })
      .returning();
    const copy = await asha.put(`/foods/${shared?.id}`, { ...food, name: "Shared poha", kcalPer100g: 222 });
    expect(copy.body.isOwn).toBe(true);
    expect(copy.body.dataSource).toBe("Your edit of Test source");
    const hers = (await asha.get("/foods?q=poha")).body;
    const his = (await ravi.get("/foods?q=poha")).body;
    expect(hers.map((f: { kcalPer100g: number }) => f.kcalPer100g)).toEqual([222]);
    expect(his.map((f: { kcalPer100g: number }) => f.kcalPer100g)).toEqual([100]);
    expect((await ravi.del(`/foods/${shared?.id}`)).status).toBe(404);
  });

  it("units, weights and workouts", async () => {
    const unit = (await asha.post("/units", { name: "my katori", amount: 160, measure: "ml" })).body;
    expect((await ravi.get("/units")).body).toEqual([]);
    expect((await ravi.del(`/units/${unit.id}`)).status).toBe(404);

    const hers = (await asha.get("/weights")).body.weights;
    expect((await ravi.get("/weights")).body.weights.map((w: { weightKg: number }) => w.weightKg)).toEqual([82]);
    expect((await ravi.put(`/weights/${hers[0].id}`, { weightKg: 50, measuredAt: now })).status).toBe(404);
    expect((await ravi.del(`/weights/${hers[0].id}`)).status).toBe(404);

    const workout = { startedAt: now, type: "Strength", durationMin: 40, activeKcal: 200 };
    const session = (await asha.post("/workouts", workout)).body;
    expect((await ravi.put(`/workouts/${session.id}`, workout)).status).toBe(404);
    expect((await ravi.del(`/workouts/${session.id}`)).status).toBe(404);
    expect((await ravi.get("/day/today")).body.workouts).toEqual([]);
    // The same workout at the same moment belongs to each person separately.
    const same = await ravi.post("/workouts", workout);
    expect(same.status).toBe(201);
    await ravi.del(`/workouts/${same.body.id}`);
  });

  it("activity, day status, profile and analytics", async () => {
    const today = (await asha.get("/day/today")).body.today;
    await asha.put(`/day/${today}/activity`, { steps: 9000, activeKcal: 300 });
    await asha.put(`/day/${today}/status`, { isComplete: true });
    const his = (await ravi.get("/day/today")).body;
    expect(his.activity).toBeNull();
    expect(his.isComplete).toBe(false);
    expect((await ravi.get("/profile")).body.profile.goalWeightKg).toBe(PROFILE.goalWeightKg);
    const stats = (await ravi.get("/analytics?days=30")).body;
    expect(stats.days.every((d: { kcal: number | null; steps: number | null }) => d.kcal === null && d.steps === null)).toBe(true);
  });

  it("sync tokens write to their owner only", async () => {
    const token = (await asha.post("/sync-token", { label: "iPhone" })).body.token;
    expect((await ravi.get("/sync-token")).body.active).toBeNull();
    const today = (await asha.get("/day/today")).body.today;
    const sync = await ravi.send(
      "POST",
      "/health/sync",
      { time_zone: "Asia/Kolkata", days: [{ date: today, steps: 1234 }], workouts: [], user_id: "ravi" },
      { authorization: `Bearer ${token}` },
    );
    expect(sync.status).toBe(200);
    expect((await ravi.get("/day/today")).body.activity).toBeNull();
    await ravi.del("/sync-token");
    expect((await asha.get("/sync-token")).body.active).not.toBeNull();
  });

  it("exports", async () => {
    await ravi.post("/meals", mealBody("Ravi dinner"));
    for (const file of ["kalpulse.json", "meals.csv", "weights.csv", "activity.csv", "workouts.csv"]) {
      const text = JSON.stringify((await ravi.get(`/export/${file}`)).body);
      expect(text, file).not.toMatch(/asha/i);
      expect(text, file).not.toMatch(/password|token_hash|scrypt/i);
    }
  });
});
