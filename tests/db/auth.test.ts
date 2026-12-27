import { ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessions, users } from "../../server/db/schema.js";
import { LOGIN_LIMITS } from "../../server/lib/login-limit.js";
import { addUser, createWorld, PASSWORD, type World } from "./helper.js";

let world: World;
beforeAll(async () => {
  world = await createWorld();
  await addUser(world, "asha");
});
afterAll(() => world.close());

const login = (email: string, password: string, ip?: string) => {
  const client = world.client(ip);
  return client.post("/auth/login", { email, password }).then((reply) => ({ client, reply }));
};

describe("login", () => {
  it("logs in with the right password and keeps the session", async () => {
    const { client, reply } = await login("Asha@Example.com ", PASSWORD, "10.1.0.1");
    expect(reply.status).toBe(200);
    expect(reply.body.user.email).toBe("asha@example.com");
    expect(JSON.stringify(reply.body)).not.toContain("scrypt");
    const cookie = reply.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=7776000/i);
    expect((await client.get("/me")).status).toBe(200);
  });

  it("stores the session token only as a hash", async () => {
    const { client } = await login("asha@example.com", PASSWORD, "10.1.0.2");
    const token = client.cookie.split("=")[1] ?? "";
    const rows = await world.db.select().from(sessions);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.tokenHash === token)).toBe(false);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await login("asha@example.com", "not the password", "10.1.0.3");
    const unknown = await login("nobody@example.com", "not the password", "10.1.0.3");
    expect(wrong.reply.status).toBe(401);
    expect(unknown.reply.status).toBe(401);
    expect(unknown.reply.body).toEqual(wrong.reply.body);
  });

  it("limits failed logins through the database", async () => {
    for (let i = 0; i < LOGIN_LIMITS.emailAndIp; i++) {
      expect((await login("asha@example.com", "guess number one", "10.1.0.4")).reply.status).toBe(401);
    }
    // A fresh client shares nothing with the earlier ones except the database.
    expect((await login("asha@example.com", PASSWORD, "10.1.0.4")).reply.status).toBe(429);
    expect((await login("asha@example.com", PASSWORD, "10.1.0.5")).reply.status).toBe(200);
  });

  it("logs out for real, so the old cookie stops working", async () => {
    const { client } = await login("asha@example.com", PASSWORD, "10.1.0.6");
    const old = client.cookie;
    await client.post("/auth/logout");
    client.cookie = old;
    expect((await client.get("/me")).status).toBe(401);
  });

  it("refuses an expired session and renews one in use", async () => {
    const { client } = await login("asha@example.com", PASSWORD, "10.1.0.7");
    const day = 86_400_000;
    await world.db.update(sessions).set({ lastSeenAt: new Date(Date.now() - 2 * day), expiresAt: new Date(Date.now() + day) });
    const renewed = await client.get("/me");
    expect(renewed.status).toBe(200);
    expect(renewed.headers.get("set-cookie")).toBeTruthy();
    const rows = await world.db.select().from(sessions);
    expect(Math.max(...rows.map((r) => r.expiresAt.getTime()))).toBeGreaterThan(Date.now() + 80 * day);
    await world.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await client.get("/me")).status).toBe(401);
  });
});

describe("registration", () => {
  const person = (name: string, patch = {}) => ({ email: `${name}@example.com`, password: PASSWORD, name, ...patch });

  it("takes two accounts, even when several people try at once, then closes", async () => {
    // One account exists already.
    expect((await world.client().get("/auth/status")).body).toEqual({ registrationOpen: true });
    expect((await world.client("10.2.0.1").post("/auth/register", person("short", { password: "too short" }))).status).toBe(400);
    expect((await world.client("10.2.0.1").post("/auth/register", person("asha"))).status).toBe(409);
    const names = ["ravi", "intruder", "stranger"];
    const replies = await Promise.all(names.map((n, i) => world.client(`10.2.1.${i}`).post("/auth/register", person(n))));
    expect(replies.map((r) => r.status).sort()).toEqual([201, 403, 403]);
    expect(await world.db.select().from(users)).toHaveLength(2);
    expect((await world.client().get("/auth/status")).body).toEqual({ registrationOpen: false });
    expect((await world.client("10.2.0.2").post("/auth/register", person("late"))).body.error.code).toBe("registration_closed");
  });

  it("logs the new person straight in", async () => {
    const [second] = await world.db.select().from(users).where(ne(users.email, "asha@example.com"));
    const { reply } = await login(second?.email ?? "", PASSWORD, "10.2.0.3");
    expect(reply.body.hasProfile).toBe(false);
  });
});

describe("requests from elsewhere", () => {
  it("needs a login for every private route", async () => {
    const stranger = world.client("10.1.0.10");
    const routes = ["/me", "/profile", "/day/today", "/meals/recent", "/saved-meals", "/foods", "/units", "/weights"];
    for (const path of [...routes, "/sync-token", "/analytics", "/export/kalpulse.json", "/export/meals.csv"]) {
      expect((await stranger.get(path)).status, path).toBe(401);
    }
  });

  it("refuses a change sent by another site", async () => {
    const { client } = await login("asha@example.com", PASSWORD, "10.1.0.11");
    const evil = await client.send("POST", "/units", { name: "x", amount: 1, measure: "g" }, { origin: "https://evil.test" });
    expect(evil.status).toBe(403);
  });

  it("keeps API replies out of every cache", async () => {
    const { client } = await login("asha@example.com", PASSWORD, "10.1.0.12");
    expect((await client.get("/me")).headers.get("cache-control")).toBe("no-store");
  });
});
