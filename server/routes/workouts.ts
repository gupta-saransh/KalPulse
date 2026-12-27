import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { workoutInputSchema } from "../../shared/api.js";
import { localDateOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import { workouts } from "../db/schema.js";
import { ApiError, badInput, idParam, notFound, readBody } from "../http.js";
import { requireProfile, todayFor } from "../services/profile.js";
import { workoutDto } from "./day.js";

const clash = () => new ApiError(409, "same_workout", "You already have that workout at that time.");

export const workoutRoutes = new Hono<AppEnv>()
  .post("/", async (c) => {
    const { db } = c.var.deps;
    const input = await readBody(c, workoutInputSchema);
    const profile = await requireProfile(db, c.var.user.id);
    const startedAt = new Date(input.startedAt);
    const localDate = localDateOf(startedAt, profile.timeZone);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    const [row] = await db
      .insert(workouts)
      .values({ ...input, startedAt, localDate, userId: profile.userId, source: "manual" })
      .onConflictDoNothing({ target: [workouts.userId, workouts.startedAt, workouts.type] })
      .returning();
    if (!row) throw clash();
    return c.json(workoutDto(row, profile.timeZone), 201);
  })
  /** An edited workout counts as typed by hand, so a later sync leaves it alone. */
  .put("/:id", async (c) => {
    const { db } = c.var.deps;
    const id = idParam(c);
    const input = await readBody(c, workoutInputSchema);
    const profile = await requireProfile(db, c.var.user.id);
    const startedAt = new Date(input.startedAt);
    const localDate = localDateOf(startedAt, profile.timeZone);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    const [other] = await db
      .select({ id: workouts.id })
      .from(workouts)
      .where(
        and(eq(workouts.userId, profile.userId), eq(workouts.startedAt, startedAt), eq(workouts.type, input.type)),
      )
      .limit(1);
    if (other && other.id !== id) throw clash();
    const [row] = await db
      .update(workouts)
      .set({ ...input, startedAt, localDate, source: "manual" })
      .where(and(eq(workouts.id, id), eq(workouts.userId, profile.userId)))
      .returning();
    if (!row) throw notFound();
    return c.json(workoutDto(row, profile.timeZone));
  })
  .delete("/:id", async (c) => {
    const rows = await c.var.deps.db
      .delete(workouts)
      .where(and(eq(workouts.id, idParam(c)), eq(workouts.userId, c.var.user.id)))
      .returning({ id: workouts.id });
    if (rows.length === 0) throw notFound();
    return c.json({ ok: true });
  });
