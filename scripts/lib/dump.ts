import { count, getTableColumns } from "drizzle-orm";
import type { Db } from "../../server/db/client.js";
import * as schema from "../../server/db/schema.js";

/** Parents before children, so rows can go back in this order. Logins and rate limits are left out. */
const TABLES = {
  users: schema.users,
  profiles: schema.profiles,
  foods: schema.foods,
  meals: schema.meals,
  mealItems: schema.mealItems,
  userUnits: schema.userUnits,
  savedMeals: schema.savedMeals,
  savedMealItems: schema.savedMealItems,
  weights: schema.weights,
  dailyActivity: schema.dailyActivity,
  workouts: schema.workouts,
  dayStatus: schema.dayStatus,
  syncTokens: schema.syncTokens,
};
type Name = keyof typeof TABLES;
export interface Dump {
  app: "KalPulse";
  savedAt: string;
  tables: Partial<Record<Name, Record<string, unknown>[]>>;
}

/** Older backups have no list of extra photos. */
export const photoPathsIn = (dump: Dump): string[] =>
  (dump.tables.meals ?? []).flatMap((m) => [m.photoPath, ...((m.morePhotoPaths as unknown[] | undefined) ?? [])]).filter((p) => typeof p === "string");

export async function dumpAll(db: Db): Promise<Dump> {
  const tables: Dump["tables"] = {};
  for (const name of Object.keys(TABLES) as Name[]) tables[name] = await db.select().from(TABLES[name]);
  return { app: "KalPulse", savedAt: new Date().toISOString(), tables };
}

/** Only into an empty database, so it can never overwrite anything. */
export async function restoreAll(db: Db, dump: Dump): Promise<void> {
  const [row] = await db.select({ n: count() }).from(schema.users);
  if (Number(row?.n ?? 0) > 0) throw new Error("This database already has accounts. Restore needs an empty one.");
  for (const name of Object.keys(TABLES) as Name[]) {
    const table = TABLES[name];
    const dates = Object.entries(getTableColumns(table)).filter(([, c]) => c.getSQLType().startsWith("timestamp")).map(([key]) => key);
    const rows = (dump.tables[name] ?? []).map((r) => ({
      ...r,
      ...Object.fromEntries(dates.map((key) => [key, r[key] ? new Date(r[key] as string) : null])),
    }));
    for (let i = 0; i < rows.length; i += 100) {
      // The rows came out of this same table. onConflict covers foods already imported from INDB.
      await db.insert(table).values(rows.slice(i, i + 100) as never).onConflictDoNothing();
    }
  }
}
