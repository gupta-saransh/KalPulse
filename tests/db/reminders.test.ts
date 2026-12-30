import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pushSubscriptions, remindersSent } from "../../server/db/schema.js";
import { pushKeyPair } from "../../server/lib/push.js";
import { sendReminders } from "../../server/services/reminders.js";
import { createWorld, item, readyClient, type Client, type World } from "./helper.js";

let world: World;
let delhi: Client;
let london: Client;
const device = (name: string) => ({ endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: "key", auth: "auth" } });
const run = (at: string) => sendReminders(world.db, world.deps.push, "https://kalpulse.test", new Date(at));
const who = () => world.push.sent.map((s) => `${s.target.endpoint.split("/").at(-1)}:${s.message.tag}`);

beforeAll(async () => {
  world = await createWorld();
  delhi = await readyClient(world, "delhi");
  london = await readyClient(world, "london", { timeZone: "Europe/London" });
  await delhi.post("/push/devices", device("delhi"));
  await london.post("/push/devices", device("london"));
});
beforeEach(async () => {
  world.push.sent = [];
  world.push.answer = "sent";
  await world.db.delete(remindersSent);
});
afterAll(() => world.close());

describe("meal reminders", () => {
  it("follow each person's own time zone, once per meal", async () => {
    // 08:35 in Delhi is 03:05 in London.
    expect(await run("2026-03-10T03:05:00Z")).toEqual({ sent: 1 });
    expect(await run("2026-03-10T03:35:00Z")).toEqual({ sent: 0 });
    expect(who()).toEqual(["delhi:meal-breakfast"]);
    // 08:35 in London is 14:05 in Delhi, inside the lunch window.
    expect(await run("2026-03-10T08:35:00Z")).toEqual({ sent: 2 });
    expect(who().slice(1).sort()).toEqual(["delhi:meal-lunch", "london:meal-breakfast"]);
    // Next day, the same meal again.
    expect(await run("2026-03-11T03:05:00Z")).toEqual({ sent: 1 });
  });

  it("stay quiet for a meal that is already logged", async () => {
    const meal = await delhi.post("/meals", { eatenAt: "2026-03-12T02:00:00Z", mealType: "breakfast", description: "", items: [item()] });
    expect(await run("2026-03-12T03:05:00Z")).toEqual({ sent: 0 });
    await delhi.del(`/meals/${meal.body.id}`);
    expect(await run("2026-03-12T03:35:00Z")).toEqual({ sent: 1 });
  });

  it("try again after a failure", async () => {
    world.push.answer = "failed";
    expect(await run("2026-03-13T03:05:00Z")).toEqual({ sent: 0 });
    world.push.answer = "sent";
    expect(await run("2026-03-13T03:35:00Z")).toEqual({ sent: 1 });
  });

  it("forget a phone that turned notifications off", async () => {
    world.push.answer = "gone";
    await run("2026-03-14T03:05:00Z");
    expect((await world.db.select().from(pushSubscriptions)).map((d) => d.endpoint)).toEqual([device("london").endpoint]);
    await delhi.post("/push/devices", device("delhi"));
  });

  it("move with the phone when the other person logs in on it", async () => {
    await london.post("/push/devices", device("delhi"));
    expect(await run("2026-03-15T03:05:00Z")).toEqual({ sent: 0 });
    await delhi.post("/push/devices", device("delhi"));
  });

  it("need the shared secret, and a real notification service", async () => {
    process.env.CRON_SECRET = "a-long-test-secret";
    expect((await world.client().get("/cron/reminders")).status).toBe(401);
    expect((await world.client().send("GET", "/cron/reminders", undefined, { authorization: "Bearer a-long-test-secret" })).status).toBe(200);
    delete process.env.CRON_SECRET;
    expect((await world.client().send("GET", "/cron/reminders", undefined, { authorization: "Bearer " })).status).toBe(401);
    expect((await delhi.post("/push/devices", { ...device("x"), endpoint: "https://localhost/x" })).status).toBe(400);
    expect((await world.client().post("/push/devices", device("x"))).status).toBe(401);
  });

  it("use one stable key pair", async () => {
    const [a, b] = await Promise.all([pushKeyPair(world.db), pushKeyPair(world.db)]);
    expect(a.publicKey).toBe(b.publicKey);
    const reply = await delhi.get("/push/key");
    expect(reply.body).toEqual({ publicKey: a.publicKey });
  });
});
