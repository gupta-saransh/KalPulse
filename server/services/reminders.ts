import { and, eq, inArray } from "drizzle-orm";
import { localDateOf, localTimeOf } from "../../shared/dates.js";
import { REMINDER_TEXT, reminderDue } from "../../shared/reminders.js";
import type { DbLike } from "../db/client.js";
import { meals, profiles, pushSubscriptions, remindersSent } from "../db/schema.js";
import { pushKeyPair, type PushMessage, type PushResult, type PushSender } from "../lib/push.js";

type Device = typeof pushSubscriptions.$inferSelect;

/** Sends to every device given, and forgets the ones that no longer accept notifications. */
export async function sendToDevices(
  db: DbLike,
  push: PushSender,
  devices: Device[],
  message: PushMessage,
  subject: string,
): Promise<PushResult[]> {
  if (devices.length === 0) return [];
  const { publicKey, privateKey } = await pushKeyPair(db);
  const results = await Promise.all(devices.map((d) => push(d, message, { publicKey, privateKey, subject })));
  const gone = devices.filter((_, i) => results[i] === "gone").map((d) => d.id);
  if (gone.length > 0) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  return results;
}

/**
 * Runs every half hour. Each person gets a reminder at their own local meal times,
 * once per meal and day, and none for a meal they already logged.
 */
export async function sendReminders(db: DbLike, push: PushSender, subject: string, now = new Date()): Promise<{ sent: number }> {
  const rows = await db
    .select({ device: pushSubscriptions, timeZone: profiles.timeZone })
    .from(pushSubscriptions)
    .innerJoin(profiles, eq(profiles.userId, pushSubscriptions.userId));

  let sent = 0;
  for (const [userId, own] of Map.groupBy(rows, (r) => r.device.userId)) {
    const timeZone = own[0]?.timeZone ?? "UTC";
    const mealType = reminderDue(localTimeOf(now, timeZone));
    if (!mealType) continue;
    const localDate = localDateOf(now, timeZone);

    const logged = await db
      .select({ id: meals.id })
      .from(meals)
      .where(and(eq(meals.userId, userId), eq(meals.localDate, localDate), eq(meals.mealType, mealType), eq(meals.status, "confirmed")))
      .limit(1);
    if (logged.length > 0) continue;

    const claimed = await db
      .insert(remindersSent)
      .values({ userId, localDate, mealType })
      .onConflictDoNothing()
      .returning({ id: remindersSent.id });
    const claim = claimed[0];
    if (!claim) continue;

    const message = { ...REMINDER_TEXT[mealType], url: "/add", tag: `meal-${mealType}` };
    const results = await sendToDevices(db, push, own.map((r) => r.device), message, subject);
    if (results.includes("sent")) sent += 1;
    // Nothing arrived, so the next run may try again.
    else await db.delete(remindersSent).where(eq(remindersSent.id, claim.id));
  }
  return { sent };
}
