import { z } from "zod";
import type { Accuracy } from "./calc/accuracy.js";
import type { CorrectedResult } from "./calc/corrected.js";
import type { Macros } from "./calc/nutrition.js";
import type { StreakResult } from "./calc/streak.js";
import type { TargetResult } from "./calc/target.js";
import type { TrendPoint } from "./calc/trend.js";
import type { Verdict } from "./calc/verdict.js";
import { isLocalDate, isTimeZone } from "./dates.js";

/** Every request body the API accepts, and the shapes it sends back. */

export const localDateSchema = z.string().refine(isLocalDate, "Use a date like 2026-01-31.");
export const timeZoneSchema = z.string().max(64).refine(isTimeZone, "That time zone is not known.");
const instant = z.iso.datetime({ offset: true });
const amount = (max: number) => z.number().finite().min(0).max(max);

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
export const mealTypeSchema = z.enum(MEAL_TYPES);
export const itemSourceSchema = z.enum(["food_table", "ai_estimate", "manual"]);
export const confidenceSchema = z.enum(["high", "medium", "low"]);

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(256),
});

/** The app is for two people. Registration closes itself after that. */
export const MAX_ACCOUNTS = 2;
export const MIN_PASSWORD_LENGTH = 12;
export const registerSchema = loginSchema.extend({
  name: z.string().trim().min(1, "Add your name.").max(40),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`).max(128),
});

export const profileSchema = z.object({
  heightCm: z.number().min(120).max(230),
  birthDate: localDateSchema,
  sexForFormula: z.enum(["male", "female"]),
  activityLevel: z.enum(["sedentary", "light", "moderate", "very"]),
  goalWeightKg: z.number().min(30).max(250),
  targetPaceKgPerWeek: z.number().min(0).max(1.5),
  calorieTargetOverride: z.number().int().min(800).max(6000).nullable(),
  timeZone: timeZoneSchema,
});
export type ProfileInput = z.infer<typeof profileSchema>;

export const itemInputSchema = z.object({
  id: z.uuid().optional(),
  foodId: z.uuid().nullable().default(null),
  name: z.string().trim().min(1, "Give this item a name.").max(120),
  quantity: amount(1000),
  unit: z.string().trim().min(1).max(40),
  grams: amount(10_000),
  kcal: amount(10_000),
  proteinG: amount(1000),
  carbsG: amount(2000),
  fatG: amount(1000),
  source: itemSourceSchema,
});
export type ItemInput = z.infer<typeof itemInputSchema>;

export const mealInputSchema = z.object({
  eatenAt: instant,
  mealType: mealTypeSchema,
  description: z.string().max(1000).default(""),
  items: z.array(itemInputSchema).min(1, "Add at least one item.").max(40),
});
export type MealInput = z.infer<typeof mealInputSchema>;

export const draftFieldsSchema = z.object({
  eatenAt: instant,
  mealType: mealTypeSchema,
  description: z.string().max(1000).default(""),
});

export const analyseSchema = z.object({
  description: z.string().max(1000).optional(),
  answer: z
    .object({ question: z.string().max(300), answer: z.string().max(200) })
    .nullable()
    .default(null),
});

export const saveMealAsSchema = z.object({ mealId: z.uuid(), name: z.string().trim().min(1).max(80) });
export const renameSchema = z.object({ name: z.string().trim().min(1).max(80) });
export const logSavedSchema = z.object({ eatenAt: instant, mealType: mealTypeSchema });

export const foodInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  kcalPer100g: amount(950),
  proteinPer100g: amount(100),
  carbsPer100g: amount(100),
  fatPer100g: amount(100),
  defaultUnit: z.string().trim().min(1).max(40),
  gramsPerUnit: z.number().positive().max(5000),
  sourceNote: z.string().trim().max(300).default(""),
});
export type FoodInput = z.infer<typeof foodInputSchema>;

export const unitInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  amount: z.number().positive().max(5000),
  measure: z.enum(["g", "ml"]),
});

export const weightInputSchema = z.object({
  weightKg: z.number().min(25).max(350),
  measuredAt: instant,
});

export const activityInputSchema = z.object({
  steps: z.number().int().min(0).max(200_000).nullable(),
  activeKcal: amount(10_000).nullable(),
});

export const workoutInputSchema = z.object({
  startedAt: instant,
  type: z.string().trim().min(1).max(60),
  durationMin: amount(1440).nullable(),
  activeKcal: amount(10_000).nullable(),
});

export const dayStatusSchema = z.object({ isComplete: z.boolean() });
export const acceptMaintenanceSchema = z.object({ kcal: z.number().int().min(800).max(6000).nullable() });
export const tokenInputSchema = z.object({ label: z.string().trim().min(1).max(40) });

/**
 * Shortcuts often sends numbers as text, sometimes with a unit or a comma.
 * Anything that is not a clean number counts as missing, never as zero.
 */
const looseNumber = (max: number) =>
  z.unknown().transform((value): number | null => {
    if (value === null || value === undefined) return null;
    const text = String(value).replace(/,/g, "").trim();
    const match = /^(\d+(?:\.\d+)?)(?:\s*[a-z]+)?$/i.exec(text);
    if (!match) return null;
    const n = Number(match[1]);
    return Number.isFinite(n) && n <= max ? n : null;
  });

export const syncSchema = z.object({
  time_zone: timeZoneSchema,
  days: z
    .array(
      z.object({
        date: localDateSchema,
        steps: looseNumber(200_000).optional().transform((v) => v ?? null),
        active_kcal: looseNumber(10_000).optional().transform((v) => v ?? null),
      }),
    )
    .max(14)
    .default([]),
  workouts: z
    .array(
      z.object({
        started_at: instant,
        type: z.string().trim().min(1).max(60),
        duration_min: looseNumber(1440).optional().transform((v) => v ?? null),
        active_kcal: looseNumber(10_000).optional().transform((v) => v ?? null),
      }),
    )
    .max(60)
    .default([]),
});

/* Reminders */

/** When reminders go out, in the user's own time zone. Also the default time for a past meal. */
export const MEAL_TIMES: Record<MealType, string> = { breakfast: "08:30", lunch: "13:00", snack: "17:00", dinner: "20:30" };

const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

/** The server calls this address, so only real notification services are accepted. */
export const pushEndpointSchema = z.string().max(1000).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}, "Unknown notification service");
export const pushSubscriptionSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export const pushDeviceSchema = z.object({ endpoint: pushEndpointSchema });

/** Photos in one meal. All of them travel in one request, under Vercel's 4.5 MB limit. */
export const MAX_PHOTOS = 4;

/* Responses */


export type MealType = (typeof MEAL_TYPES)[number];

export interface ItemDto extends Omit<ItemInput, "id"> {
  id: string;
  confidence: z.infer<typeof confidenceSchema> | null;
  assumption: string | null;
  aiOriginalGrams: number | null;
  aiOriginalKcal: number | null;
}

export interface MealDto {
  id: string;
  eatenAt: string;
  localDate: string;
  localTime: string;
  mealType: MealType;
  description: string;
  hasPhoto: boolean;
  photoCount: number;
  status: "draft" | "confirmed";
  items: ItemDto[];
  totals: Macros;
}

export interface AnalyseResponse {
  meal: MealDto;
  question: { text: string; options: string[] } | null;
  note: string | null;
}

export interface MeDto {
  user: { id: string; email: string; name: string };
  hasProfile: boolean;
  aiAvailable: boolean;
}

export interface ProfileDto {
  profile: ProfileInput & { acceptedMaintenanceKcal: number | null };
  weightKg: number;
  bmi: number;
  target: TargetResult;
  formulaMaintenanceKcal: number;
}

export interface WorkoutDto {
  id: string;
  startedAt: string;
  localDate: string;
  localTime: string;
  type: string;
  durationMin: number | null;
  activeKcal: number | null;
  source: "manual" | "shortcut";
}

export interface DayDto {
  timeZone: string;
  date: string;
  today: string;
  meals: MealDto[];
  drafts: MealDto[];
  totals: Macros;
  target: TargetResult;
  activity: { steps: number | null; activeKcal: number | null; source: string } | null;
  workouts: WorkoutDto[];
  weightKg: number | null;
  isComplete: boolean;
  streak: StreakResult;
}

export interface WeightDto {
  id: string;
  measuredAt: string;
  localDate: string;
  weightKg: number;
}

export interface WeightsDto {
  weights: WeightDto[];
  trend: TrendPoint[];
  goalWeightKg: number;
  heightCm: number;
}

export interface FoodDto extends FoodInput {
  id: string;
  isOwn: boolean;
  dataSource: string;
}

export interface UnitDto {
  id: string;
  name: string;
  amount: number;
  measure: "g" | "ml";
}

export interface SavedMealDto {
  id: string;
  name: string;
  mealType: MealType;
  items: Omit<ItemDto, "confidence" | "assumption" | "aiOriginalGrams" | "aiOriginalKcal">[];
  totals: Macros;
}

export interface SyncTokenDto {
  active: { id: string; label: string; createdAt: string; lastUsedAt: string | null } | null;
}

export interface WeekSummary {
  weekStart: string;
  daysLogged: number;
  averageKcal: number | null;
  averageProteinG: number | null;
  averageSteps: number | null;
  workouts: number;
  workoutMinutes: number;
}

export interface AnalyticsDto {
  from: string;
  to: string;
  goalWeightKg: number;
  target: TargetResult;
  weighIns: { date: string; weightKg: number }[];
  trend: TrendPoint[];
  days: { date: string; kcal: number | null; steps: number | null; isComplete: boolean }[];
  weeks: WeekSummary[];
  verdict: Verdict;
  corrected: CorrectedResult;
  acceptedMaintenanceKcal: number | null;
  formulaMaintenanceKcal: number;
  accuracy: Accuracy | null;
}
