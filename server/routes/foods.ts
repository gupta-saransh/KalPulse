import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { foodInputSchema } from "../../shared/api.js";
import type { AppEnv } from "../context.js";
import { foods } from "../db/schema.js";
import { idParam, notFound, readBody } from "../http.js";
import { foodDto, visibleFoods } from "../services/foods.js";

const likeSafe = (text: string) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

export const foodRoutes = new Hono<AppEnv>()
  /** No search text returns the user's own foods. */
  .get("/", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const words = (c.req.query("q") ?? "").trim().slice(0, 80).split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      const own = await db.select().from(foods).where(eq(foods.ownerUserId, userId)).orderBy(asc(foods.name)).limit(200);
      return c.json(own.map(foodDto));
    }
    const hits = words.map((word) => {
      const like = `%${likeSafe(word)}%`;
      return or(sql`${foods.name} ilike ${like}`, sql`${foods.aliases}::text ilike ${like}`);
    });
    const start = `${likeSafe(words.join(" "))}%`;
    const rows = await db
      .select()
      .from(foods)
      .where(and(visibleFoods(db, userId), ...hits))
      .orderBy(
        desc(sql`case when ${foods.ownerUserId} is null then 0 else 1 end`),
        desc(sql`case when ${foods.name} ilike ${start} then 1 else 0 end`),
        sql`length(${foods.name})`,
        asc(foods.name),
      )
      .limit(30);
    return c.json(rows.map(foodDto));
  })
  .post("/", async (c) => {
    const input = await readBody(c, foodInputSchema);
    const [row] = await c.var.deps.db
      .insert(foods)
      .values({ ...input, ownerUserId: c.var.user.id, dataSource: "Added by you" })
      .returning();
    if (!row) throw notFound();
    return c.json(foodDto(row), 201);
  })
  /** Shared rows never change. Editing one makes this user's own version. */
  .put("/:id", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const id = idParam(c);
    const input = await readBody(c, foodInputSchema);
    const [target] = await db
      .select()
      .from(foods)
      .where(and(eq(foods.id, id), or(eq(foods.ownerUserId, userId), isNull(foods.ownerUserId))))
      .limit(1);
    if (!target) throw notFound();

    const isOwn = target.ownerUserId === userId;
    const mine = and(eq(foods.ownerUserId, userId), isOwn ? eq(foods.id, id) : eq(foods.replacesFoodId, id));
    const [updated] = await db.update(foods).set(input).where(mine).returning();
    if (updated) return c.json(foodDto(updated));

    const [copy] = await db
      .insert(foods)
      .values({ ...input, ownerUserId: userId, replacesFoodId: id, dataSource: `Your edit of ${target.dataSource}` })
      .returning();
    if (!copy) throw notFound();
    return c.json(foodDto(copy), 201);
  })
  .delete("/:id", async (c) => {
    const rows = await c.var.deps.db
      .delete(foods)
      .where(and(eq(foods.id, idParam(c)), eq(foods.ownerUserId, c.var.user.id)))
      .returning({ id: foods.id });
    if (rows.length === 0) throw notFound();
    return c.json({ ok: true });
  });
