import { eq } from "drizzle-orm";
import readXlsxFile from "read-excel-file/node";
import { createDb } from "../server/db/client.js";
import { foods } from "../server/db/schema.js";
import { loadEnv } from "./lib/env.js";

/**
 * Loads the Indian Nutrient Databank (INDB). Every number comes from the file.
 * Safe to run again: rows that are already there are skipped.
 * The file is not in this repo, because its authors state no licence.
 */
const SOURCE = "INDB 2024.11";
const file = process.argv.find((a) => a.endsWith(".xlsx")) ?? "data/indb/INDB.xlsx";
const dryRun = process.argv.includes("--dry-run");

const read = (await readXlsxFile(file)) as unknown;
const rows = (Array.isArray((read as unknown[])[0]) ? read : (read as { data: unknown }[])[0]?.data) as unknown[][];
const head = (rows[0] ?? []).map(String);
const column = (name: string) => {
  const i = head.indexOf(name);
  if (i < 0) throw new Error(`Column ${name} is missing from ${file}`);
  return i;
};
const col = {
  code: column("food_code"),
  name: column("food_name"),
  primary: column("primarysource"),
  kcal: column("energy_kcal"),
  carbs: column("carb_g"),
  protein: column("protein_g"),
  fat: column("fat_g"),
  unit: column("servings_unit"),
  unitKcal: column("unit_serving_energy_kcal"),
};
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** "Hot tea (Garam Chai)" can be found by either name. */
function aliasesOf(name: string): string[] {
  const match = /^(.+?)\s*\((.+)\)\s*$/.exec(name);
  if (!match) return [];
  return [match[1] ?? "", ...(match[2] ?? "").split(/[/,]/)].map((s) => s.trim()).filter((s) => s.length > 2);
}

/**
 * INDB counts all the frying oil in fried dishes as eaten, so a plate of pakora
 * comes out at 4,500 kcal. Rows like that are left out, not corrected by guesswork.
 */
const MAX_FAT_PER_100G = 40;
const MAX_KCAL_PER_SERVING = 1000;
const MAX_MACRO_MISMATCH = 0.25;

function looksWrong(kcal: number, protein: number, carbs: number, fat: number, servingKcal: number): boolean {
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  const mismatch = kcal > 30 && Math.abs(fromMacros - kcal) / kcal > MAX_MACRO_MISMATCH;
  return fat > MAX_FAT_PER_100G || servingKcal > MAX_KCAL_PER_SERVING || mismatch;
}

const values: (typeof foods.$inferInsert)[] = [];
const skipped: string[] = [];
for (const row of rows.slice(1)) {
  const name = String(row[col.name] ?? "").trim().replace(/\s+/g, " ");
  const [kcal, protein, carbs, fat] = [col.kcal, col.protein, col.carbs, col.fat].map((i) => Number(row[i] ?? NaN)) as [
    number, number, number, number,
  ];
  const servingKcal = Number(row[col.unitKcal]) || 0;
  const usable = name && !looksWrong(kcal, protein, carbs, fat, servingKcal) && [kcal, protein, carbs, fat].every((n) => Number.isFinite(n) && n >= 0) && kcal <= 950;
  if (!usable) {
    skipped.push(name || "(no name)");
    continue;
  }
  // INDB gives energy per 100 g and per serving, which together give the serving weight.
  const grams = kcal > 0 ? (servingKcal / kcal) * 100 : NaN;
  const hasServing = Number.isFinite(grams) && grams >= 1 && grams <= 2000;
  values.push({
    name,
    aliases: aliasesOf(name),
    kcalPer100g: round(kcal),
    proteinPer100g: round(protein),
    carbsPer100g: round(carbs),
    fatPer100g: round(fat),
    defaultUnit: hasServing ? String(row[col.unit] ?? "serving").trim() || "serving" : "100 g",
    gramsPerUnit: hasServing ? round(grams, 1) : 100,
    dataSource: SOURCE,
    sourceNote: `Recipe ${String(row[col.code])}, from ${String(row[col.primary])}`,
  });
}
console.log(`${values.length} foods read, ${skipped.length} left out because the numbers cannot be right.`);

if (dryRun) {
  for (const v of values.filter((_, i) => i % 90 === 0)) console.log(`  ${v.name} | ${v.kcalPer100g} kcal/100 g | ${v.gramsPerUnit} g per ${v.defaultUnit}`);
} else {
  loadEnv();
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set in .env");
  const db = createDb(process.env.DATABASE_URL, 2);
  try {
    const there = await db.select({ note: foods.sourceNote }).from(foods).where(eq(foods.dataSource, SOURCE));
    const known = new Set(there.map((r) => r.note));
    const fresh = values.filter((v) => !known.has(v.sourceNote ?? ""));
    for (let i = 0; i < fresh.length; i += 100) await db.insert(foods).values(fresh.slice(i, i + 100));
    console.log(`${fresh.length} added, ${known.size} were already there.`);
  } catch (error) {
    const cause = (error as { cause?: Error }).cause ?? (error as Error);
    console.error("Import failed:", cause.message);
    process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
}
