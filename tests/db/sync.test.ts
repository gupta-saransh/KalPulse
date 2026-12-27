import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncTokens } from "../../server/db/schema.js";
import { addDays } from "../../shared/dates.js";
import { createWorld, readyClient, type Client, type World } from "./helper.js";

let world: World;
let me: Client;
let token: string;
let today: string;

beforeAll(async () => {
  world = await createWorld();
  me = await readyClient(world, "asha");
  token = (await me.post("/sync-token", { label: "iPhone 17" })).body.token;
  today = (await me.get("/day/today")).body.today;
});
afterAll(() => world.close());

const phone = () => world.client("10.9.9.9");
const sync = (body: object, bearer = token) =>
  phone().send("POST", "/health/sync", { time_zone: "Asia/Kolkata", ...body }, { authorization: `Bearer ${bearer}`, origin: "" });
const day = async (date: string) => (await me.get(`/day/${date}`)).body;

describe("health sync", () => {
  it("does not double count when the same week is sent again", async () => {
    const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, -i), steps: 5000 + i, active_kcal: 200 }));
    const workouts = [{ started_at: `${addDays(today, -1)}T07:00:00+05:30`, type: "Run", duration_min: 30, active_kcal: 250 }];
    for (let i = 0; i < 3; i++) expect((await sync({ days, workouts })).body).toEqual({ ok: true, days: 7, workouts: 1 });
    expect((await day(today)).activity).toMatchObject({ steps: 5000, activeKcal: 200, source: "shortcut" });
    expect((await day(addDays(today, -1))).workouts).toHaveLength(1);
  });

  it("takes newer numbers, and never lets a missing or zero value replace a real one", async () => {
    const date = addDays(today, -2);
    await sync({ days: [{ date, steps: 8000, active_kcal: 310 }] });
    await sync({ days: [{ date }] });
    await sync({ days: [{ date, steps: null, active_kcal: "" }] });
    await sync({ days: [{ date, steps: 0, active_kcal: 0 }] });
    expect((await day(date)).activity).toMatchObject({ steps: 8000, activeKcal: 310 });
    await sync({ days: [{ date, steps: 8500 }] });
    expect((await day(date)).activity).toMatchObject({ steps: 8500, activeKcal: 310 });
  });

  it("reads the kinds of text Shortcuts sends", async () => {
    const date = addDays(today, -3);
    await sync({ days: [{ date, steps: "9,412", active_kcal: "287.4 kcal" }] });
    expect((await day(date)).activity).toMatchObject({ steps: 9412, activeKcal: 287.4 });
    await sync({ days: [{ date, steps: "No data" }] });
    expect((await day(date)).activity).toMatchObject({ steps: 9412 });
  });

  it("accepts the same date twice in one request", async () => {
    const date = addDays(today, -4);
    const reply = await sync({ days: [{ date, steps: 100 }, { date, active_kcal: 50 }, { date, steps: 0 }] });
    expect(reply.status).toBe(200);
    expect((await day(date)).activity).toMatchObject({ steps: 100, activeKcal: 50 });
  });

  it("leaves numbers typed by hand alone until they are cleared", async () => {
    const date = addDays(today, -5);
    await me.put(`/day/${date}/activity`, { steps: 12000, activeKcal: null });
    await sync({ days: [{ date, steps: 400, active_kcal: 90 }] });
    expect((await day(date)).activity).toMatchObject({ steps: 12000, source: "manual" });
    await me.put(`/day/${date}/activity`, { steps: null, activeKcal: null });
    expect((await day(date)).activity).toBeNull();
    await sync({ days: [{ date, steps: 400 }] });
    expect((await day(date)).activity).toMatchObject({ steps: 400, source: "shortcut" });
  });

  it("puts a workout on the right local day", async () => {
    // 19:00 UTC is 00:30 the next day in India.
    const utcDay = addDays(today, -6);
    await sync({ workouts: [{ started_at: `${addDays(utcDay, -1)}T19:00:00Z`, type: "Late walk" }] });
    const types = (await day(utcDay)).workouts.map((w: { type: string }) => w.type);
    expect(types).toContain("Late walk");
  });

  it("limits a request to 14 days, checks its shape and ignores the future", async () => {
    const days = Array.from({ length: 15 }, (_, i) => ({ date: addDays(today, -i), steps: 1 }));
    expect((await sync({ days })).status).toBe(400);
    expect((await sync({ days: [{ date: "2026-02-30", steps: 1 }] })).status).toBe(400);
    expect((await sync({ time_zone: "Mars/Base", days: [] })).status).toBe(400);
    expect((await sync({ days: [{ date: addDays(today, 3), steps: 1 }] })).body.days).toBe(0);
  });

  it("records the last successful sync", async () => {
    await sync({ days: [] });
    const { active } = (await me.get("/sync-token")).body;
    expect(Date.now() - Date.parse(active.lastUsedAt)).toBeLessThan(60_000);
  });
});

describe("sync tokens", () => {
  it("are stored as a hash and shown once", async () => {
    const rows = await world.db.select().from(syncTokens);
    expect(rows.every((r) => r.tokenHash !== token)).toBe(true);
    expect(JSON.stringify((await me.get("/sync-token")).body)).not.toContain(token);
  });

  it("stop working when replaced or revoked", async () => {
    const next = (await me.post("/sync-token", { label: "New phone" })).body.token;
    expect((await sync({ days: [] })).status).toBe(401);
    expect((await sync({ days: [] }, next)).status).toBe(200);
    await me.del("/sync-token");
    expect((await sync({ days: [] }, next)).status).toBe(401);
    expect((await sync({ days: [] }, "")).status).toBe(401);
  });

  it("a login cookie is not enough for the sync address", async () => {
    expect((await me.post("/health/sync", { time_zone: "Asia/Kolkata", days: [] })).status).toBe(401);
  });
});
