import { sql } from "drizzle-orm";
import {
  bool,
  cockroachTable,
  date,
  float,
  index,
  int4,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/cockroach-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () =>
  at("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const localDate = () => date("local_date", { mode: "string" }).notNull();

export const users = cockroachTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_email_key").on(t.email)],
);

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const sessions = cockroachTable(
  "sessions",
  {
    id: id(),
    userId: userId(),
    tokenHash: text("token_hash").notNull(),
    lastSeenAt: at("last_seen_at").notNull().defaultNow(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sessions_token_key").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** Kept in the database because serverless functions do not share memory. */
export const loginAttempts = cockroachTable(
  "login_attempts",
  {
    id: id(),
    bucket: text("bucket").notNull(),
    attemptedAt: at("attempted_at").notNull().defaultNow(),
  },
  (t) => [index("login_attempts_bucket_idx").on(t.bucket, t.attemptedAt)],
);

export const profiles = cockroachTable(
  "profiles",
  {
    id: id(),
    userId: userId(),
    heightCm: float("height_cm").notNull(),
    birthDate: date("birth_date", { mode: "string" }).notNull(),
    sexForFormula: text("sex_for_formula").$type<"male" | "female">().notNull(),
    activityLevel: text("activity_level").$type<"sedentary" | "light" | "moderate" | "very">().notNull(),
    goalWeightKg: float("goal_weight_kg").notNull(),
    targetPaceKgPerWeek: float("target_pace_kg_per_week").notNull(),
    calorieTargetOverride: int4("calorie_target_override"),
    /** Set only when the user accepts a corrected figure. */
    acceptedMaintenanceKcal: int4("accepted_maintenance_kcal"),
    timeZone: text("time_zone").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("profiles_user_key").on(t.userId)],
);

export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export type ItemSource = "food_table" | "ai_estimate" | "manual";
export type Confidence = "high" | "medium" | "low";

export const meals = cockroachTable(
  "meals",
  {
    id: id(),
    userId: userId(),
    eatenAt: at("eaten_at").notNull(),
    localDate: localDate(),
    mealType: text("meal_type").$type<MealType>().notNull(),
    description: text("description").notNull().default(""),
    photoPath: text("photo_path"),
    /** Photos after the first. */
    morePhotoPaths: jsonb("more_photo_paths")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    status: text("status").$type<"draft" | "confirmed">().notNull(),
    aiModel: text("ai_model"),
    aiRawJson: jsonb("ai_raw_json"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("meals_user_date_idx").on(t.userId, t.localDate),
    index("meals_status_created_idx").on(t.status, t.createdAt),
  ],
);

export const foods = cockroachTable(
  "foods",
  {
    id: id(),
    /** Null for shared rows from a published source. Those are read only. */
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Set when this row is one user's own version of a shared row. */
    replacesFoodId: uuid("replaces_food_id"),
    name: text("name").notNull(),
    aliases: jsonb("aliases")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    kcalPer100g: float("kcal_per_100g").notNull(),
    proteinPer100g: float("protein_per_100g").notNull(),
    carbsPer100g: float("carbs_per_100g").notNull(),
    fatPer100g: float("fat_per_100g").notNull(),
    defaultUnit: text("default_unit").notNull(),
    gramsPerUnit: float("grams_per_unit").notNull(),
    dataSource: text("data_source").notNull(),
    sourceNote: text("source_note").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("foods_owner_idx").on(t.ownerUserId), index("foods_name_idx").on(t.name)],
);

const itemColumns = () => ({
  position: int4("position").notNull().default(0),
  foodId: uuid("food_id").references(() => foods.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  quantity: float("quantity").notNull(),
  unit: text("unit").notNull(),
  grams: float("grams").notNull(),
  kcal: float("kcal").notNull(),
  proteinG: float("protein_g").notNull(),
  carbsG: float("carbs_g").notNull(),
  fatG: float("fat_g").notNull(),
  source: text("source").$type<ItemSource>().notNull(),
});

export const mealItems = cockroachTable(
  "meal_items",
  {
    id: id(),
    mealId: uuid("meal_id")
      .notNull()
      .references(() => meals.id, { onDelete: "cascade" }),
    ...itemColumns(),
    confidence: text("confidence").$type<Confidence>(),
    assumption: text("assumption"),
    aiOriginalGrams: float("ai_original_grams"),
    aiOriginalKcal: float("ai_original_kcal"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("meal_items_meal_idx").on(t.mealId)],
);

export const userUnits = cockroachTable(
  "user_units",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    amount: float("amount").notNull(),
    measure: text("measure").$type<"g" | "ml">().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("user_units_user_name_key").on(t.userId, t.name)],
);

export const savedMeals = cockroachTable(
  "saved_meals",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    mealType: text("meal_type").$type<MealType>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("saved_meals_user_idx").on(t.userId)],
);

export const savedMealItems = cockroachTable(
  "saved_meal_items",
  {
    id: id(),
    savedMealId: uuid("saved_meal_id")
      .notNull()
      .references(() => savedMeals.id, { onDelete: "cascade" }),
    ...itemColumns(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("saved_meal_items_meal_idx").on(t.savedMealId)],
);

export const weights = cockroachTable(
  "weights",
  {
    id: id(),
    userId: userId(),
    measuredAt: at("measured_at").notNull(),
    localDate: localDate(),
    weightKg: float("weight_kg").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("weights_user_date_idx").on(t.userId, t.localDate)],
);

export const dailyActivity = cockroachTable(
  "daily_activity",
  {
    id: id(),
    userId: userId(),
    localDate: localDate(),
    steps: int4("steps"),
    activeKcal: float("active_kcal"),
    source: text("source").$type<"manual" | "shortcut">().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("daily_activity_user_date_key").on(t.userId, t.localDate)],
);

export const workouts = cockroachTable(
  "workouts",
  {
    id: id(),
    userId: userId(),
    startedAt: at("started_at").notNull(),
    localDate: localDate(),
    type: text("type").notNull(),
    durationMin: float("duration_min"),
    activeKcal: float("active_kcal"),
    source: text("source").$type<"manual" | "shortcut">().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("workouts_user_start_type_key").on(t.userId, t.startedAt, t.type),
    index("workouts_user_date_idx").on(t.userId, t.localDate),
  ],
);

export const dayStatus = cockroachTable(
  "day_status",
  {
    id: id(),
    userId: userId(),
    localDate: localDate(),
    isComplete: bool("is_complete").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("day_status_user_date_key").on(t.userId, t.localDate)],
);

export const syncTokens = cockroachTable(
  "sync_tokens",
  {
    id: id(),
    userId: userId(),
    tokenHash: text("token_hash").notNull(),
    label: text("label").notNull(),
    lastUsedAt: at("last_used_at"),
    revokedAt: at("revoked_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("sync_tokens_hash_key").on(t.tokenHash), index("sync_tokens_user_idx").on(t.userId)],
);

/** Counts AI calls, so deleting a draft does not reset the daily limit. */
export const aiUsage = cockroachTable(
  "ai_usage",
  {
    id: id(),
    userId: userId(),
    localDate: localDate(),
    calls: int4("calls").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("ai_usage_user_date_key").on(t.userId, t.localDate)],
);

/** One row per device that has reminders on. */
export const pushSubscriptions = cockroachTable(
  "push_subscriptions",
  {
    id: id(),
    userId: userId(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_key").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

/** Claimed before sending, so a second run cannot send the same reminder again. */
export const remindersSent = cockroachTable(
  "reminders_sent",
  {
    id: id(),
    userId: userId(),
    localDate: localDate(),
    mealType: text("meal_type").$type<MealType>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("reminders_sent_key").on(t.userId, t.localDate, t.mealType)],
);

/** The key pair that signs notifications. Made on first use, so there is nothing to set up. */
export const pushKeys = cockroachTable("push_keys", {
  name: text("name").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: createdAt(),
});
