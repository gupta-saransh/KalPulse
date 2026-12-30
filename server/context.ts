import type { Analyser } from "./ai/analyse-meal.js";
import type { Db } from "./db/client.js";
import type { PhotoStore } from "./lib/photos.js";
import type { PushSender } from "./lib/push.js";
import type { SessionUser } from "./lib/session.js";

/** Everything a route needs from outside. Tests pass their own. */
export interface Deps {
  db: Db;
  photos: PhotoStore;
  analyse: Analyser;
  push: PushSender;
  aiAvailable: () => boolean;
  aiDailyLimit: number;
}

export interface AppEnv {
  Variables: { deps: Deps; user: SessionUser };
}
