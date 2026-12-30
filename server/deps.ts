import { aiAvailable, createAnalyser } from "./ai/analyse-meal.js";
import type { Deps } from "./context.js";
import { getDb, type Db } from "./db/client.js";
import { createPhotoStore } from "./lib/photos.js";
import { sendPush } from "./lib/push.js";

const DEFAULT_AI_DAILY_LIMIT = 30;

function dailyLimit(): number {
  const raw = process.env.AI_DAILY_LIMIT;
  const value = Number(raw);
  return raw && Number.isInteger(value) && value >= 0 ? value : DEFAULT_AI_DAILY_LIMIT;
}

export function createDeps(db: Db = getDb()): Deps {
  return {
    db,
    photos: createPhotoStore(),
    analyse: createAnalyser(),
    push: sendPush,
    aiAvailable,
    aiDailyLimit: dailyLimit(),
  };
}
