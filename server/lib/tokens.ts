import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const newToken = (prefix = "") => prefix + randomBytes(32).toString("base64url");

/** Tokens are long and random, so a plain fast hash is enough. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}
