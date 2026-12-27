import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { acceptMaintenanceSchema, profileSchema } from "../../shared/api.js";
import { ageOn, localDateOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import { withTx } from "../db/retry.js";
import { profiles, weights } from "../db/schema.js";
import { ApiError, badInput, readBody } from "../http.js";
import { correctedFor } from "../services/analytics.js";
import { findProfile, loadWeighIns, profileDto, requireProfile } from "../services/profile.js";

const bodySchema = profileSchema.extend({ weightKg: z.number().min(25).max(350).optional() });

export const profileRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { db } = c.var.deps;
    return c.json(await profileDto(db, await requireProfile(db, c.var.user.id)));
  })
  .put("/", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const { weightKg, ...input } = await readBody(c, bodySchema);
    const now = new Date();
    const today = localDateOf(now, input.timeZone);
    const age = ageOn(input.birthDate, today);
    if (age < 18 || age > 100) throw badInput("Check the birth date. The formula covers ages 18 to 100.");

    const [existing, weighIns] = await Promise.all([findProfile(db, userId), loadWeighIns(db, userId)]);
    if (weighIns.length === 0 && weightKg === undefined) throw badInput("Add your current weight.");

    await withTx(db, async (tx) => {
      if (existing) {
        await tx.update(profiles).set(input).where(eq(profiles.userId, userId));
      } else {
        await tx.insert(profiles).values({ ...input, userId });
      }
      if (weighIns.length === 0 && weightKg !== undefined) {
        await tx.insert(weights).values({ userId, measuredAt: now, localDate: today, weightKg });
      }
    });
    return c.json(await profileDto(db, await requireProfile(db, userId)));
  })
  /** Only a figure the server has just worked out can be accepted. */
  .put("/maintenance", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const { kcal } = await readBody(c, acceptMaintenanceSchema);
    const profile = await requireProfile(db, userId);
    if (kcal !== null) {
      const result = await correctedFor(db, profile);
      if (result.status !== "ready" || result.kcal !== kcal) {
        throw new ApiError(409, "estimate_changed", "The estimate has changed since you opened this. Take another look.");
      }
    }
    await db.update(profiles).set({ acceptedMaintenanceKcal: kcal }).where(eq(profiles.userId, userId));
    return c.json(await profileDto(db, { ...profile, acceptedMaintenanceKcal: kcal }));
  });
