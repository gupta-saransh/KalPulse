import { and, eq, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  analyseSchema,
  draftFieldsSchema,
  logSavedSchema,
  mealInputSchema,
  type AnalyseResponse,
  type MealDto,
} from "../../shared/api.js";
import { fromPer100g } from "../../shared/calc/nutrition.js";
import { localDateOf } from "../../shared/dates.js";
import { createFoodMatcher } from "../../shared/food-match.js";
import type { AiMeal } from "../ai/analyse-meal.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { withTx } from "../db/retry.js";
import { aiUsage, foods, meals, userUnits } from "../db/schema.js";
import { ApiError, badInput, idParam, notFound, parse, readBody } from "../http.js";
import { isJpeg } from "../lib/photos.js";
import { visibleFoods, type FoodRow } from "../services/foods.js";
import { copyItems, itemsFromInput, loadMeal, loadMeals, ownMeal, replaceItems, type NewItem } from "../services/meals.js";
import { requireProfile, todayFor } from "../services/profile.js";

/** Adds one to today's count, unless the limit is already reached. */
async function claimAiCall(db: DbLike, userId: string, localDate: string, limit: number): Promise<boolean> {
  if (limit <= 0) return false;
  const rows = await db
    .insert(aiUsage)
    .values({ userId, localDate, calls: 1 })
    .onConflictDoUpdate({
      target: [aiUsage.userId, aiUsage.localDate],
      set: { calls: sql`${aiUsage.calls} + 1`, updatedAt: sql`now()` },
      setWhere: lt(aiUsage.calls, limit),
    })
    .returning({ calls: aiUsage.calls });
  return rows.length > 0;
}

/** Past this gap, a shared row probably describes a different dish or portion. */
const MAX_TABLE_TO_AI_RATIO = 2;
const MIN_KCAL_TO_COMPARE = 30;

function agrees(tableKcal: number, aiKcal: number): boolean {
  const [low, high] = [Math.min(tableKcal, aiKcal), Math.max(tableKcal, aiKcal)];
  return high < MIN_KCAL_TO_COMPARE || high <= low * MAX_TABLE_TO_AI_RATIO;
}

/**
 * Calories come from the food table when the name matches, otherwise from the AI.
 * The user's own foods are always trusted. Shared ones must roughly agree with the AI.
 */
function matchItems(ai: AiMeal, table: FoodRow[]): NewItem[] {
  const match = createFoodMatcher(table.map((row) => ({ ...row, isOwn: row.ownerUserId !== null })));
  return ai.items.map((item) => {
    const found = item.grams > 0 ? match(item.name) : null;
    const trusted = found && (found.isOwn || agrees(fromPer100g(found, item.grams).kcal, item.kcal));
    const food = trusted ? found : null;
    const macros = food
      ? fromPer100g(food, item.grams)
      : { kcal: Math.round(item.kcal), proteinG: item.protein_g, carbsG: item.carbs_g, fatG: item.fat_g };
    return {
      foodId: food?.id ?? null,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      grams: item.grams,
      ...macros,
      source: food ? "food_table" : "ai_estimate",
      confidence: item.confidence,
      assumption: item.assumption || null,
      aiOriginalGrams: item.grams,
      aiOriginalKcal: item.kcal,
    };
  });
}

export const mealRoutes = new Hono<AppEnv>()
  /** Recent meals to log again, without repeats of the same plate. */
  .get("/recent", async (c) => {
    const { db } = c.var.deps;
    const { timeZone } = await requireProfile(db, c.var.user.id);
    const rows = await loadMeals(db, c.var.user.id, timeZone, eq(meals.status, "confirmed"), {
      limit: 60,
      newestFirst: true,
    });
    const seen = new Set<string>();
    const out: MealDto[] = [];
    for (const meal of rows) {
      const key = meal.items.map((i) => `${i.name.toLowerCase()}:${Math.round(i.grams)}`).sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(meal);
    }
    return c.json(out.slice(0, 15));
  })
  /** Saves the photo and the words first, so nothing is lost if the AI fails. */
  .post("/drafts", async (c) => {
    const { db, photos } = c.var.deps;
    const userId = c.var.user.id;
    const form = await c.req.parseBody();
    const input = parse(draftFieldsSchema, {
      eatenAt: form.eatenAt,
      mealType: form.mealType,
      description: form.description ?? "",
    });
    const profile = await requireProfile(db, userId);

    let bytes: Uint8Array | null = null;
    if (form.photo instanceof File && form.photo.size > 0) {
      bytes = new Uint8Array(await form.photo.arrayBuffer());
      if (!isJpeg(bytes)) throw new ApiError(415, "bad_photo", "That photo could not be read. Try another one.");
    }
    if (!bytes && !input.description.trim()) throw badInput("Add a photo or a few words about the meal.");

    const photoPath = bytes ? await photos.put(userId, bytes) : null;
    try {
      const eatenAt = new Date(input.eatenAt);
      const [row] = await db
        .insert(meals)
        .values({
          userId,
          eatenAt,
          localDate: localDateOf(eatenAt, profile.timeZone),
          mealType: input.mealType,
          description: input.description.trim(),
          photoPath,
          status: "draft",
        })
        .returning({ id: meals.id });
      return c.json(await loadMeal(db, userId, profile.timeZone, row?.id ?? ""), 201);
    } catch (error) {
      if (photoPath) await photos.remove(photoPath).catch(() => undefined);
      throw error;
    }
  })
  .post("/:id/analyse", async (c) => {
    const { db, photos, analyse, aiAvailable, aiDailyLimit } = c.var.deps;
    const userId = c.var.user.id;
    const input = await readBody(c, analyseSchema);
    const profile = await requireProfile(db, userId);
    const draft = await ownMeal(db, userId, idParam(c));
    if (draft.status !== "draft") throw new ApiError(409, "already_saved", "This meal is already saved.");

    const description = input.description?.trim() ?? draft.description;
    if (description !== draft.description) {
      await db
        .update(meals)
        .set({ description })
        .where(and(eq(meals.id, draft.id), eq(meals.userId, userId)));
    }
    if (!aiAvailable()) {
      throw new ApiError(503, "ai_unavailable", "The AI is not set up yet. You can add the items yourself.");
    }

    const photo = draft.photoPath ? await photos.get(draft.photoPath) : null;
    if (!photo && !description) throw badInput("The photo could not be loaded. Add a few words about the meal.");
    if (!(await claimAiCall(db, userId, todayFor(profile), aiDailyLimit))) {
      throw new ApiError(
        429,
        "ai_limit",
        `That was ${aiDailyLimit} AI estimates today, which is the daily limit. You can still add items yourself.`,
      );
    }

    const units = await db
      .select({ name: userUnits.name, amount: userUnits.amount, measure: userUnits.measure })
      .from(userUnits)
      .where(eq(userUnits.userId, userId));

    let result;
    try {
      result = await analyse({
        photo,
        hasPhoto: photo !== null,
        description,
        mealType: draft.mealType,
        units,
        answer: input.answer,
      });
    } catch (error) {
      console.error("AI estimate failed:", error instanceof Error ? error.name : "unknown error");
      throw new ApiError(502, "ai_failed", "The estimate did not come through. Your photo and notes are safe.");
    }

    const { meal: ai, model } = result;
    const table = ai.items.length > 0 ? await db.select().from(foods).where(visibleFoods(db, userId)) : [];
    const items = matchItems(ai, table);
    await withTx(db, async (tx) => {
      const updated = await tx
        .update(meals)
        .set({ aiModel: model, aiRawJson: ai })
        .where(and(eq(meals.id, draft.id), eq(meals.userId, userId), eq(meals.status, "draft")))
        .returning({ id: meals.id });
      if (updated.length === 0) throw notFound();
      await replaceItems(tx, draft.id, items);
    });
    const body: AnalyseResponse = {
      meal: await loadMeal(db, userId, profile.timeZone, draft.id),
      question: ai.question,
      note: ai.note,
    };
    return c.json(body);
  })
  .post("/", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const input = await readBody(c, mealInputSchema);
    const profile = await requireProfile(db, userId);
    const eatenAt = new Date(input.eatenAt);
    const items = await itemsFromInput(db, userId, input.items);
    const id = await withTx(db, async (tx) => {
      const [row] = await tx
        .insert(meals)
        .values({
          userId,
          eatenAt,
          localDate: localDateOf(eatenAt, profile.timeZone),
          mealType: input.mealType,
          description: input.description.trim(),
          status: "confirmed",
        })
        .returning({ id: meals.id });
      const mealId = row?.id ?? "";
      await replaceItems(tx, mealId, items);
      return mealId;
    });
    return c.json(await loadMeal(db, userId, profile.timeZone, id), 201);
  })
  .post("/:id/repeat", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const input = await readBody(c, logSavedSchema);
    const profile = await requireProfile(db, userId);
    const source = await loadMeal(db, userId, profile.timeZone, idParam(c));
    if (source.items.length === 0) throw notFound();
    const eatenAt = new Date(input.eatenAt);
    const id = await withTx(db, async (tx) => {
      const [row] = await tx
        .insert(meals)
        .values({
          userId,
          eatenAt,
          localDate: localDateOf(eatenAt, profile.timeZone),
          mealType: input.mealType,
          description: source.description,
          status: "confirmed",
        })
        .returning({ id: meals.id });
      const mealId = row?.id ?? "";
      await replaceItems(tx, mealId, copyItems(source.items));
      return mealId;
    });
    return c.json(await loadMeal(db, userId, profile.timeZone, id), 201);
  })
  .get("/:id", async (c) => {
    const { db } = c.var.deps;
    const { timeZone } = await requireProfile(db, c.var.user.id);
    return c.json(await loadMeal(db, c.var.user.id, timeZone, idParam(c)));
  })
  /** Saves a draft, or edits a saved meal. */
  .put("/:id", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const id = idParam(c);
    const input = await readBody(c, mealInputSchema);
    const profile = await requireProfile(db, userId);
    const before = await loadMeal(db, userId, profile.timeZone, id);
    const eatenAt = new Date(input.eatenAt);
    // The day only moves when the time does. A later time zone change must not shift old meals.
    const sameTime = eatenAt.getTime() === Date.parse(before.eatenAt);
    const items = await itemsFromInput(db, userId, input.items, before.items);
    await withTx(db, async (tx) => {
      await tx
        .update(meals)
        .set({
          eatenAt,
          localDate: sameTime ? before.localDate : localDateOf(eatenAt, profile.timeZone),
          mealType: input.mealType,
          description: input.description.trim(),
          status: "confirmed",
        })
        .where(and(eq(meals.id, id), eq(meals.userId, userId)));
      await replaceItems(tx, id, items);
    });
    return c.json(await loadMeal(db, userId, profile.timeZone, id));
  })
  .delete("/:id", async (c) => {
    const { db, photos } = c.var.deps;
    const meal = await ownMeal(db, c.var.user.id, idParam(c));
    if (meal.photoPath) await photos.remove(meal.photoPath);
    await db.delete(meals).where(and(eq(meals.id, meal.id), eq(meals.userId, c.var.user.id)));
    return c.json({ ok: true });
  })
  .get("/:id/photo", async (c) => {
    const { db, photos } = c.var.deps;
    const meal = await ownMeal(db, c.var.user.id, idParam(c));
    const bytes = meal.photoPath ? await photos.get(meal.photoPath) : null;
    if (!bytes) throw notFound();
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
    });
  });
