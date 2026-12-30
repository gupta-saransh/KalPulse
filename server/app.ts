import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv, Deps } from "./context.js";
import { ApiError } from "./http.js";
import { readSession } from "./lib/session.js";
import { safeEqual } from "./lib/tokens.js";
import { analyticsRoutes } from "./routes/analytics.js";
import { authRoutes, meDto } from "./routes/auth.js";
import { dayRoutes } from "./routes/day.js";
import { exportRoutes } from "./routes/export.js";
import { foodRoutes } from "./routes/foods.js";
import { mealRoutes } from "./routes/meals.js";
import { profileRoutes } from "./routes/profile.js";
import { pushRoutes, pushSubject } from "./routes/push.js";
import { savedMealRoutes } from "./routes/saved-meals.js";
import { healthSyncRoutes, syncTokenRoutes } from "./routes/sync.js";
import { unitRoutes } from "./routes/units.js";
import { weightRoutes } from "./routes/weights.js";
import { workoutRoutes } from "./routes/workouts.js";
import { cleanUp } from "./services/cleanup.js";
import { sendReminders } from "./services/reminders.js";

/** Under Vercel's 4.5 MB limit, so the user gets our message and not theirs. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** Another website must not be able to act with this browser's login cookie. */
function sameOrigin(c: Context): boolean {
  const origin = c.req.header("origin");
  if (!origin) return c.req.header("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === c.req.header("host");
  } catch {
    return false;
  }
}

/** Database errors carry the query values, so only the code and reason are logged. */
function logError(c: Context, error: unknown) {
  const cause = (error as { cause?: { code?: string; message?: string } }).cause;
  const reason = cause?.message ?? (error instanceof Error ? error.message.split("\n")[0] : "unknown");
  console.error(`${c.req.method} ${c.req.path} failed:`, cause?.code ?? "", reason);
}

export function createApp(getDeps: () => Deps) {
  const app = new Hono<AppEnv>().basePath("/api");

  app.use("*", secureHeaders());
  app.use("*", async (c, next) => {
    c.set("deps", getDeps());
    await next();
    if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
  });
  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new ApiError(413, "too_large", "Those photos are too large to send.");
      },
    }),
  );

  /* Routes with their own key. They never use the login cookie. */
  app.route("/health", healthSyncRoutes);
  app.use("/cron/*", async (c, next) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || !safeEqual(c.req.header("authorization") ?? "", `Bearer ${secret}`)) {
      throw new ApiError(401, "not_allowed", "Not allowed.");
    }
    await next();
  });
  app.get("/cron/cleanup", async (c) => c.json(await cleanUp(c.var.deps.db, c.var.deps.photos)));
  app.get("/cron/reminders", async (c) => c.json(await sendReminders(c.var.deps.db, c.var.deps.push, pushSubject(c))));

  app.use("*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && !sameOrigin(c)) {
      throw new ApiError(403, "wrong_origin", "That request did not come from the app.");
    }
    await next();
  });
  app.route("/auth", authRoutes);

  /* Everything below needs a login. */
  app.use("*", async (c, next) => {
    const user = await readSession(c, c.var.deps.db);
    if (!user) throw new ApiError(401, "signed_out", "Log in to continue.");
    c.set("user", user);
    await next();
  });
  app.get("/me", async (c) => c.json(await meDto(c, c.var.user)));
  app.route("/profile", profileRoutes);
  app.route("/day", dayRoutes);
  app.route("/meals", mealRoutes);
  app.route("/saved-meals", savedMealRoutes);
  app.route("/foods", foodRoutes);
  app.route("/units", unitRoutes);
  app.route("/weights", weightRoutes);
  app.route("/workouts", workoutRoutes);
  app.route("/sync-token", syncTokenRoutes);
  app.route("/push", pushRoutes);
  app.route("/analytics", analyticsRoutes);
  app.route("/export", exportRoutes);

  app.notFound((c) => c.json({ error: { code: "not_found", message: "There is nothing at this address." } }, 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status);
    }
    logError(c, error);
    return c.json({ error: { code: "server_error", message: "Something went wrong here. Try again." } }, 500);
  });
  return app;
}
