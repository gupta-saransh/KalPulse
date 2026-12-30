import { and, eq, inArray, lt } from "drizzle-orm";
import type { DbLike } from "../db/client.js";
import { loginAttempts, meals, remindersSent, sessions } from "../db/schema.js";
import type { PhotoStore } from "../lib/photos.js";
import { photoPathsOf } from "./meals.js";

export const DRAFT_HOURS = 24;
const BATCH = 200;

/** Removes drafts nobody saved, with their photos, and expired login data. */
export async function cleanUp(db: DbLike, photos: PhotoStore, now = new Date()): Promise<{ drafts: number }> {
  const before = new Date(now.getTime() - DRAFT_HOURS * 3_600_000);
  const old = await db
    .select({ id: meals.id, photoPath: meals.photoPath, morePhotoPaths: meals.morePhotoPaths })
    .from(meals)
    .where(and(eq(meals.status, "draft"), lt(meals.createdAt, before)))
    .limit(BATCH);

  const gone: string[] = [];
  for (const draft of old) {
    try {
      // Photos first. If this fails the row stays, and tomorrow's run tries again.
      await Promise.all(photoPathsOf(draft).map((path) => photos.remove(path)));
      gone.push(draft.id);
    } catch {
      console.error("Could not remove a draft photo. It will be tried again.");
    }
  }
  if (gone.length > 0) {
    await db.delete(meals).where(and(inArray(meals.id, gone), eq(meals.status, "draft")));
  }
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(loginAttempts).where(lt(loginAttempts.attemptedAt, before));
  await db.delete(remindersSent).where(lt(remindersSent.createdAt, new Date(now.getTime() - 7 * 86_400_000)));
  return { drafts: gone.length };
}
