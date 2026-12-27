import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { analyticsFor } from "../services/analytics.js";
import { requireProfile } from "../services/profile.js";

const RANGES = [30, 90, 365];

export const analyticsRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const { db } = c.var.deps;
  const asked = Number(c.req.query("days"));
  const days = RANGES.includes(asked) ? asked : 30;
  return c.json(await analyticsFor(db, await requireProfile(db, c.var.user.id), days));
});
