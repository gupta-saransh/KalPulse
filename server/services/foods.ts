import { and, eq, inArray, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { FoodDto } from "../../shared/api.js";
import type { DbLike } from "../db/client.js";
import { foods } from "../db/schema.js";

export type FoodRow = typeof foods.$inferSelect;

/** A user sees their own foods, plus shared ones they have not replaced. */
export function visibleFoods(db: DbLike, userId: string): SQL | undefined {
  const replaced = db
    .select({ id: sql<string>`${foods.replacesFoodId}` })
    .from(foods)
    .where(and(eq(foods.ownerUserId, userId), sql`${foods.replacesFoodId} is not null`));
  return or(eq(foods.ownerUserId, userId), and(isNull(foods.ownerUserId), notInArray(foods.id, replaced)));
}

export async function visibleFoodIds(db: DbLike, userId: string, ids: (string | null)[]): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return new Set();
  const rows = await db
    .select({ id: foods.id })
    .from(foods)
    // A replaced shared row is still a valid link for an older meal.
    .where(and(inArray(foods.id, wanted), or(eq(foods.ownerUserId, userId), isNull(foods.ownerUserId))));
  return new Set(rows.map((r) => r.id));
}

export function foodDto(row: FoodRow): FoodDto {
  return {
    id: row.id,
    name: row.name,
    aliases: row.aliases,
    kcalPer100g: row.kcalPer100g,
    proteinPer100g: row.proteinPer100g,
    carbsPer100g: row.carbsPer100g,
    fatPer100g: row.fatPer100g,
    defaultUnit: row.defaultUnit,
    gramsPerUnit: row.gramsPerUnit,
    sourceNote: row.sourceNote,
    dataSource: row.dataSource,
    isOwn: row.ownerUserId !== null,
  };
}
