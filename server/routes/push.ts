import { and, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { pushDeviceSchema, pushSubscriptionSchema } from "../../shared/api.js";
import type { AppEnv } from "../context.js";
import { pushSubscriptions } from "../db/schema.js";
import { ApiError, readBody } from "../http.js";
import { pushKeyPair } from "../lib/push.js";
import { sendToDevices } from "../services/reminders.js";

/** Push services want a contact address. The site itself is enough, so no email is shared. */
export const pushSubject = (c: Context) => `https://${new URL(c.req.url).host}`;

export const pushRoutes = new Hono<AppEnv>()
  .get("/key", async (c) => c.json({ publicKey: (await pushKeyPair(c.var.deps.db)).publicKey }))
  /** A phone belongs to whoever turned reminders on last. */
  .post("/devices", async (c) => {
    const { endpoint, keys } = await readBody(c, pushSubscriptionSchema);
    const owner = { userId: c.var.user.id, p256dh: keys.p256dh, auth: keys.auth };
    await c.var.deps.db
      .insert(pushSubscriptions)
      .values({ endpoint, ...owner })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: owner });
    return c.json({ ok: true }, 201);
  })
  .post("/devices/remove", async (c) => {
    const { endpoint } = await readBody(c, pushDeviceSchema);
    await c.var.deps.db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, c.var.user.id)));
    return c.json({ ok: true });
  })
  .post("/test", async (c) => {
    const { db, push } = c.var.deps;
    const { endpoint } = await readBody(c, pushDeviceSchema);
    const devices = await db
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, c.var.user.id)));
    const message = { title: "Reminders are on.", body: "This is how they will look.", url: "/", tag: "test" };
    const [result] = await sendToDevices(db, push, devices, message, pushSubject(c));
    if (result !== "sent") throw new ApiError(502, "push_failed", "The test did not go out. Turn reminders off and on, then try again.");
    return c.json({ ok: true });
  });
