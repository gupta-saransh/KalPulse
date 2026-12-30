import { eq } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import type { DbLike } from "../db/client.js";
import { pushKeys } from "../db/schema.js";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushMessage {
  title: string;
  body: string;
  /** Path inside the app to open on tap. */
  url: string;
  tag: string;
}
export interface PushSigner {
  publicKey: string;
  privateKey: string;
  /** Who to contact about these messages. The push services require it. */
  subject: string;
}
/** "gone" means the device turned notifications off, so its row can be removed. */
export type PushResult = "sent" | "gone" | "failed";
export type PushSender = (target: PushTarget, message: PushMessage, signer: PushSigner) => Promise<PushResult>;

const NAME = "vapid";

/** Two first calls at once must end up with the same pair, so the stored row wins. */
export async function pushKeyPair(db: DbLike): Promise<{ publicKey: string; privateKey: string }> {
  const read = () => db.select().from(pushKeys).where(eq(pushKeys.name, NAME)).limit(1);
  const [known] = await read();
  if (known) return known;
  await db.insert(pushKeys).values({ name: NAME, ...generateVAPIDKeys() }).onConflictDoNothing();
  const [made] = await read();
  if (!made) throw new Error("The notification keys could not be stored");
  return made;
}

/** A late reminder is worse than none, so the push service drops it after an hour. */
const KEEP_SECONDS = 3600;

export const sendPush: PushSender = async (target, message, signer) => {
  try {
    await sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(message),
      { vapidDetails: signer, TTL: KEEP_SECONDS, urgency: "high", timeout: 10_000 },
    );
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    console.error("Notification not sent:", status ?? (error instanceof Error ? error.name : "unknown error"));
    return "failed";
  }
};
