import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { foods, mealItems, meals } from "../../server/db/schema.js";
import { cleanUp } from "../../server/services/cleanup.js";
import { aiMeal, createWorld, item, readyClient, type Client, type World } from "./helper.js";

let world: World;
let me: Client;
const now = () => new Date().toISOString();

beforeAll(async () => {
  world = await createWorld();
  me = await readyClient(world, "asha");
  await world.db.insert(foods).values({
    name: "Test dal",
    aliases: ["Dal test"],
    kcalPer100g: 90,
    proteinPer100g: 5,
    carbsPer100g: 12,
    fatPer100g: 2,
    defaultUnit: "katori",
    gramsPerUnit: 150,
    dataSource: "Test source",
  });
});
afterAll(() => world.close());

describe("logging a meal with a photo", () => {
  it("goes from draft to estimate to saved, and only then counts", async () => {
    const draft = await me.draft({ photo: true, description: "dal at home" });
    expect(draft.status).toBe(201);
    expect(draft.body.status).toBe("draft");

    const estimate = await me.post(`/meals/${draft.body.id}/analyse`);
    expect(estimate.status).toBe(200);
    const [dal] = estimate.body.meal.items;
    // 150 g at 90 kcal per 100 g from the table, not the 180 the AI said.
    expect(dal).toMatchObject({ kcal: 135, source: "food_table", aiOriginalKcal: 180, aiOriginalGrams: 150 });
    expect((await me.get("/day/today")).body.totals.kcal).toBe(0);

    const saved = await me.put(`/meals/${draft.body.id}`, {
      eatenAt: draft.body.eatenAt,
      mealType: "lunch",
      description: "dal at home",
      items: [{ ...dal, grams: 200, kcal: 180, aiOriginalKcal: 1 }],
    });
    expect(saved.body.status).toBe("confirmed");
    expect(saved.body.items[0]).toMatchObject({ grams: 200, kcal: 180, aiOriginalKcal: 180, aiOriginalGrams: 150 });
    expect((await me.get("/day/today")).body.totals.kcal).toBe(180);
  });

  it("marks what is not in the food table as an estimate", async () => {
    world.ai.reply = async () => ({
      meal: aiMeal({ items: [{ ...aiMeal().items[0]!, name: "Mystery sabzi", kcal: 210 }] }),
      model: "test-model",
      usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 },
    });
    const draft = await me.draft({ description: "sabzi" });
    const { body } = await me.post(`/meals/${draft.body.id}/analyse`);
    expect(body.meal.items[0]).toMatchObject({ kcal: 210, source: "ai_estimate", foodId: null });
    await me.del(`/meals/${draft.body.id}`);
  });

  it("does not trust a shared food that is far from the AI's figure", async () => {
    world.ai.reply = async () => ({
      meal: aiMeal({ items: [{ ...aiMeal().items[0]!, kcal: 400 }] }),
      model: "test-model",
      usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 },
    });
    const draft = await me.draft({ description: "rich dal" });
    const { body } = await me.post(`/meals/${draft.body.id}/analyse`);
    expect(body.meal.items[0]).toMatchObject({ kcal: 400, source: "ai_estimate" });
    await me.del(`/meals/${draft.body.id}`);
  });

  it("keeps the photo and the words when the AI fails", async () => {
    world.ai.reply = async () => {
      throw new Error("model is down");
    };
    const draft = await me.draft({ photo: true, description: "first words" });
    const failed = await me.post(`/meals/${draft.body.id}/analyse`, { description: "better words" });
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe("ai_failed");
    const kept = (await me.get(`/meals/${draft.body.id}`)).body;
    expect(kept).toMatchObject({ description: "better words", hasPhoto: true, status: "draft" });
    // Manual entry still works from the same draft.
    const manual = await me.put(`/meals/${draft.body.id}`, {
      eatenAt: kept.eatenAt,
      mealType: "lunch",
      description: kept.description,
      items: [item()],
    });
    expect(manual.body).toMatchObject({ status: "confirmed", hasPhoto: true });
    await me.del(`/meals/${draft.body.id}`);
  });

  it("stops at the daily AI limit, even when drafts are deleted", async () => {
    const other = await readyClient(world, "limit");
    world.ai.reply = async () => ({ meal: aiMeal(), model: "m", usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 } });
    for (let i = 0; i < 5; i++) {
      const draft = await other.draft({ description: "dal" });
      expect((await other.post(`/meals/${draft.body.id}/analyse`)).status).toBe(200);
      await other.del(`/meals/${draft.body.id}`);
    }
    const draft = await other.draft({ description: "dal" });
    const blocked = await other.post(`/meals/${draft.body.id}/analyse`);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("ai_limit");
  });

  it("counts parallel AI calls correctly", async () => {
    const other = await readyClient(world, "parallel");
    const drafts = await Promise.all(Array.from({ length: 8 }, () => other.draft({ description: "dal" })));
    const replies = await Promise.all(drafts.map((d) => other.post(`/meals/${d.body.id}/analyse`)));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
  });

  it("offers manual entry when no AI key is set", async () => {
    world.ai.ready = false;
    const draft = await me.draft({ description: "dal" });
    expect((await me.post(`/meals/${draft.body.id}/analyse`)).body.error.code).toBe("ai_unavailable");
    world.ai.ready = true;
    await me.del(`/meals/${draft.body.id}`);
  });

  it("refuses files that are not JPEG, and empty drafts", async () => {
    const form = new FormData();
    form.set("eatenAt", now());
    form.set("mealType", "lunch");
    form.set("photo", new File(["<svg onload=alert(1)>"], "photo.jpg", { type: "image/jpeg" }));
    expect((await me.send("POST", "/meals/drafts", form)).status).toBe(415);
    expect((await me.draft({ description: "  " })).status).toBe(400);
  });
});

describe("editing and deleting", () => {
  it("replaces items and removes them with the meal", async () => {
    const body = { eatenAt: now(), mealType: "snack", description: "", items: [item(), item({ name: "Chai", kcal: 90 })] };
    const made = (await me.post("/meals", body)).body;
    expect(made.totals.kcal).toBe(330);
    const edited = (await me.put(`/meals/${made.id}`, { ...body, items: [made.items[1]] })).body;
    expect(edited.items.map((i: { name: string }) => i.name)).toEqual(["Chai"]);
    await me.del(`/meals/${made.id}`);
    expect((await me.get(`/meals/${made.id}`)).status).toBe(404);
    expect(await world.db.select().from(mealItems).where(eq(mealItems.mealId, made.id))).toHaveLength(0);
  });

  it("keeps up to four photos in order, and removes them all with the meal", async () => {
    const before = world.photos.files.size;
    let seen = 0;
    world.ai.reply = async (input) => {
      seen = input.photos.length;
      return { meal: aiMeal(), model: "m", usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 } };
    };
    const draft = await me.draft({ photos: 4 });
    expect(draft.body).toMatchObject({ hasPhoto: true, photoCount: 4 });
    const last = await Promise.all([0, 1, 2, 3].map(async (i) => (await me.get(`/meals/${draft.body.id}/photo/${i}`)).body.at(-1)));
    expect(last).toEqual(["\u0000", "\u0001", "\u0002", "\u0003"]);
    expect((await me.get(`/meals/${draft.body.id}/photo/4`)).status).toBe(404);
    await me.post(`/meals/${draft.body.id}/analyse`);
    expect(seen).toBe(4);
    await me.del(`/meals/${draft.body.id}`);
    expect(world.photos.files.size).toBe(before);
    expect((await me.draft({ photos: 5 })).status).toBe(400);
    expect(world.photos.files.size).toBe(before);
  });

  it("removes the photo with the meal", async () => {
    const draft = await me.draft({ photo: true });
    const count = world.photos.files.size;
    await me.del(`/meals/${draft.body.id}`);
    expect(world.photos.files.size).toBe(count - 1);
  });

  it("rejects numbers that make no sense", async () => {
    const body = (patch: Record<string, unknown>) => ({ eatenAt: now(), mealType: "snack", items: [item(patch)] });
    expect((await me.post("/meals", body({ kcal: -5 }))).status).toBe(400);
    expect((await me.post("/meals", body({ grams: 1e9 }))).status).toBe(400);
    expect((await me.post("/meals", { ...body({}), items: [] })).status).toBe(400);
    expect((await me.get("/meals/not-a-uuid")).status).toBe(404);
  });
});

describe("saved and recent meals", () => {
  it("logs a saved meal in one call and leaves AI history behind", async () => {
    const meal = (await me.post("/meals", { eatenAt: now(), mealType: "breakfast", items: [item({ name: "Poha" })] })).body;
    const saved = (await me.post("/saved-meals", { mealId: meal.id, name: "Usual poha" })).body;
    expect(saved.totals.kcal).toBe(240);
    const logged = await me.post(`/saved-meals/${saved.id}/log`, { eatenAt: now(), mealType: "breakfast" });
    expect(logged.body).toMatchObject({ status: "confirmed", description: "Usual poha" });
    expect(logged.body.items[0].aiOriginalKcal).toBeNull();
    // Deleting the saved meal leaves what was logged from it.
    await me.del(`/saved-meals/${saved.id}`);
    expect((await me.get(`/meals/${logged.body.id}`)).status).toBe(200);
  });

  it("lists each plate once in recent meals and can repeat it", async () => {
    const recent = (await me.get("/meals/recent")).body;
    const names = recent.map((m: { items: { name: string }[] }) => m.items.map((i) => i.name).join());
    expect(names.filter((n: string) => n === "Poha")).toHaveLength(1);
    const again = await me.post(`/meals/${recent[0].id}/repeat`, { eatenAt: now(), mealType: "dinner" });
    expect(again.status).toBe(201);
    expect(again.body.mealType).toBe("dinner");
  });
});

describe("clean-up", () => {
  it("removes drafts and photos after 24 hours and nothing else", async () => {
    const old = (await me.draft({ photo: true, description: "old" })).body;
    const fresh = (await me.draft({ photo: true, description: "fresh" })).body;
    const saved = (await me.post("/meals", { eatenAt: now(), mealType: "snack", items: [item()] })).body;
    const longAgo = new Date(Date.now() - 25 * 3_600_000);
    for (const id of [old.id, saved.id]) await world.db.update(meals).set({ createdAt: longAgo }).where(eq(meals.id, id));

    // Hidden from Today even before the daily job runs.
    const today = (await me.get("/day/today")).body;
    expect(today.drafts.map((d: { id: string }) => d.id)).not.toContain(old.id);

    const before = world.photos.files.size;
    await cleanUp(world.db, world.photos);
    expect(world.photos.files.size).toBe(before - 1);
    expect((await me.get(`/meals/${old.id}`)).status).toBe(404);
    expect((await me.get(`/meals/${fresh.id}`)).status).toBe(200);
    expect((await me.get(`/meals/${saved.id}`)).status).toBe(200);
  });

  it("only runs with the cron secret", async () => {
    process.env.CRON_SECRET = "s3cret-for-test";
    expect((await me.get("/cron/cleanup")).status).toBe(401);
    const ok = await me.send("GET", "/cron/cleanup", undefined, { authorization: "Bearer s3cret-for-test" });
    expect(ok.status).toBe(200);
    delete process.env.CRON_SECRET;
    const unset = await me.send("GET", "/cron/cleanup", undefined, { authorization: "Bearer undefined" });
    expect(unset.status).toBe(401);
  });
});
