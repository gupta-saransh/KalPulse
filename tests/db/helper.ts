import type { Hono } from "hono";
import type { AiMeal, Analyser } from "../../server/ai/analyse-meal.js";
import { createApp } from "../../server/app.js";
import type { AppEnv, Deps } from "../../server/context.js";
import type { Db } from "../../server/db/client.js";
import { users } from "../../server/db/schema.js";
import { hashPassword } from "../../server/lib/password.js";
import type { PhotoStore } from "../../server/lib/photos.js";
import type { PushMessage, PushResult, PushTarget } from "../../server/lib/push.js";
import { startLocalDb } from "../../scripts/lib/local-db.js";

export const PASSWORD = "correct horse battery";
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const HOST = "kalpulse.test";

export const PROFILE = {
  heightCm: 175,
  birthDate: "1994-05-20",
  sexForFormula: "male",
  activityLevel: "light",
  goalWeightKg: 72,
  targetPaceKgPerWeek: 0.4,
  calorieTargetOverride: null,
  timeZone: "Asia/Kolkata",
  weightKg: 82,
};

export function item(patch: Record<string, unknown> = {}) {
  return {
    foodId: null,
    name: "Roti",
    quantity: 2,
    unit: "piece",
    grams: 80,
    kcal: 240,
    proteinG: 8,
    carbsG: 46,
    fatG: 3,
    source: "manual",
    ...patch,
  };
}

export function aiMeal(patch: Partial<AiMeal> = {}): AiMeal {
  return {
    items: [
      {
        name: "Test dal",
        quantity: 1,
        unit: "katori",
        grams: 150,
        kcal: 180,
        protein_g: 9,
        carbs_g: 24,
        fat_g: 5,
        confidence: "medium",
        assumption: null,
      },
    ],
    question: null,
    note: null,
    ...patch,
  };
}

export function memoryPhotos(): PhotoStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  let n = 0;
  return {
    files,
    async put(userId, bytes) {
      const path = `meals/${userId}/${++n}.jpg`;
      files.set(path, bytes);
      return path;
    },
    async putAt(path, bytes) {
      files.set(path, bytes);
    },
    get: async (path) => files.get(path) ?? null,
    async remove(path) {
      files.delete(path);
    },
  };
}

export interface Reply<T> {
  status: number;
  body: T;
  headers: Headers;
}

/** Acts like one signed-in browser. */
export class Client {
  cookie = "";
  constructor(
    private app: Hono<AppEnv>,
    private ip = "10.0.0.1",
  ) {}

  // Tests read many shapes. Each one checks the fields it cares about.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async send<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
    const isForm = body instanceof FormData;
    const res = await this.app.request(`http://${HOST}/api${path}`, {
      method,
      headers: {
        host: HOST,
        origin: `http://${HOST}`,
        "x-real-ip": this.ip,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0] ?? "";
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Photos and CSV files are not JSON.
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }
  get = (path: string) => this.send("GET", path);
  post = (path: string, body: unknown = {}) => this.send("POST", path, body);
  put = (path: string, body: unknown) => this.send("PUT", path, body);
  del = (path: string) => this.send("DELETE", path);

  draft(fields: { description?: string; photo?: boolean; photos?: number; eatenAt?: string } = {}) {
    const form = new FormData();
    form.set("eatenAt", fields.eatenAt ?? new Date().toISOString());
    form.set("mealType", "lunch");
    form.set("description", fields.description ?? "");
    for (let i = 0; i < (fields.photos ?? (fields.photo ? 1 : 0)); i++) {
      form.append("photo", new File([JPEG, new Uint8Array([i])], "photo.jpg", { type: "image/jpeg" }));
    }
    return this.send("POST", "/meals/drafts", form);
  }
}

export interface World {
  db: Db;
  app: Hono<AppEnv>;
  deps: Deps;
  photos: ReturnType<typeof memoryPhotos>;
  /** Swap this in a test to change what the AI returns. */
  ai: { reply: Analyser; ready: boolean };
  /** Every notification that would have gone out, and what the push service answers. */
  push: { sent: { target: PushTarget; message: PushMessage }[]; answer: PushResult };
  client: (ip?: string) => Client;
  close: () => Promise<void>;
}

let hash: Promise<string> | undefined;

export async function createWorld(): Promise<World> {
  const local = await startLocalDb();
  const photos = memoryPhotos();
  const ai: World["ai"] = {
    ready: true,
    reply: async () => ({ meal: aiMeal(), model: "test-model", usage: { inputTokens: 1, outputTokens: 1, webSearches: 0 } }),
  };
  const push: World["push"] = { sent: [], answer: "sent" };
  const deps: Deps = {
    push: async (target, message) => {
      push.sent.push({ target, message });
      return push.answer;
    },
    db: local.db,
    photos,
    analyse: (input) => ai.reply(input),
    aiAvailable: () => ai.ready,
    aiDailyLimit: 5,
  };
  const app = createApp(() => deps);
  return { db: local.db, app, deps, photos, ai, push, client: (ip) => new Client(app, ip), close: local.close };
}

export async function addUser(world: World, name: string): Promise<string> {
  hash ??= hashPassword(PASSWORD);
  const [row] = await world.db
    .insert(users)
    .values({ email: `${name}@example.com`, name, passwordHash: await hash })
    .returning({ id: users.id });
  return row?.id ?? "";
}

/** A user who is logged in and has a profile. */
export async function readyClient(world: World, name: string, profile: Record<string, unknown> = {}): Promise<Client> {
  await addUser(world, name);
  const client = world.client();
  const login = await client.post("/auth/login", { email: `${name}@example.com`, password: PASSWORD });
  if (login.status !== 200) throw new Error(`Login failed with ${login.status}`);
  const saved = await client.put("/profile", { ...PROFILE, ...profile });
  if (saved.status !== 200) throw new Error(`Profile failed: ${JSON.stringify(saved.body)}`);
  return client;
}
