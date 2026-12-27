import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { logSavedSchema, renameSchema, saveMealAsSchema, type SavedMealDto } from "../../shared/api.js";
import { sumMacros } from "../../shared/calc/nutrition.js";
import { localDateOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { withTx } from "../db/retry.js";
import { meals, savedMealItems, savedMeals } from "../db/schema.js";
import { idParam, notFound, readBody } from "../http.js";
import { copyItems, loadMeal, replaceItems } from "../services/meals.js";
import { requireProfile } from "../services/profile.js";

async function loadSaved(db: DbLike, userId: string, id?: string): Promise<SavedMealDto[]> {
  const rows = await db
    .select()
    .from(savedMeals)
    .where(and(eq(savedMeals.userId, userId), id ? eq(savedMeals.id, id) : undefined))
    .orderBy(asc(savedMeals.name));
  if (rows.length === 0) return [];
  const items = await db
    .select()
    .from(savedMealItems)
    .where(
      inArray(
        savedMealItems.savedMealId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(savedMealItems.position));
  return rows.map((row) => {
    const own = items
      .filter((i) => i.savedMealId === row.id)
      .map(({ savedMealId: _meal, position: _position, createdAt: _created, updatedAt: _updated, ...item }) => item);
    return { id: row.id, name: row.name, mealType: row.mealType, items: own, totals: sumMacros(own) };
  });
}

export const savedMealRoutes = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await loadSaved(c.var.deps.db, c.var.user.id)))
  .post("/", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const { mealId, name } = await readBody(c, saveMealAsSchema);
    const { timeZone } = await requireProfile(db, userId);
    const meal = await loadMeal(db, userId, timeZone, mealId);
    if (meal.items.length === 0) throw notFound();
    const id = await withTx(db, async (tx) => {
      const [row] = await tx
        .insert(savedMeals)
        .values({ userId, name, mealType: meal.mealType })
        .returning({ id: savedMeals.id });
      const savedMealId = row?.id ?? "";
      await tx
        .insert(savedMealItems)
        .values(copyItems(meal.items).map((item, position) => ({ ...item, savedMealId, position })));
      return savedMealId;
    });
    return c.json((await loadSaved(db, userId, id))[0], 201);
  })
  .put("/:id", async (c) => {
    const { db } = c.var.deps;
    const id = idParam(c);
    const { name } = await readBody(c, renameSchema);
    const rows = await db
      .update(savedMeals)
      .set({ name })
      .where(and(eq(savedMeals.id, id), eq(savedMeals.userId, c.var.user.id)))
      .returning({ id: savedMeals.id });
    if (rows.length === 0) throw notFound();
    return c.json((await loadSaved(db, c.var.user.id, id))[0]);
  })
  .delete("/:id", async (c) => {
    const rows = await c.var.deps.db
      .delete(savedMeals)
      .where(and(eq(savedMeals.id, idParam(c)), eq(savedMeals.userId, c.var.user.id)))
      .returning({ id: savedMeals.id });
    if (rows.length === 0) throw notFound();
    return c.json({ ok: true });
  })
  .post("/:id/log", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const input = await readBody(c, logSavedSchema);
    const { timeZone } = await requireProfile(db, userId);
    const [saved] = await loadSaved(db, userId, idParam(c));
    if (!saved) throw notFound();
    const eatenAt = new Date(input.eatenAt);
    const id = await withTx(db, async (tx) => {
      const [row] = await tx
        .insert(meals)
        .values({
          userId,
          eatenAt,
          localDate: localDateOf(eatenAt, timeZone),
          mealType: input.mealType,
          description: saved.name,
          status: "confirmed",
        })
        .returning({ id: meals.id });
      const mealId = row?.id ?? "";
      await replaceItems(tx, mealId, copyItems(saved.items));
      return mealId;
    });
    return c.json(await loadMeal(db, userId, timeZone, id), 201);
  });
