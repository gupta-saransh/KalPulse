import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { unitInputSchema, type UnitDto } from "../../shared/api.js";
import type { AppEnv } from "../context.js";
import { userUnits } from "../db/schema.js";
import { idParam, notFound, readBody } from "../http.js";

const dto = (row: typeof userUnits.$inferSelect): UnitDto => ({
  id: row.id,
  name: row.name,
  amount: row.amount,
  measure: row.measure,
});

export const unitRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const rows = await c.var.deps.db
      .select()
      .from(userUnits)
      .where(eq(userUnits.userId, c.var.user.id))
      .orderBy(asc(userUnits.name));
    return c.json(rows.map(dto));
  })
  /** The same name again updates that unit. */
  .post("/", async (c) => {
    const input = await readBody(c, unitInputSchema);
    const [row] = await c.var.deps.db
      .insert(userUnits)
      .values({ ...input, userId: c.var.user.id })
      .onConflictDoUpdate({
        target: [userUnits.userId, userUnits.name],
        set: { amount: input.amount, measure: input.measure, updatedAt: sql`now()` },
      })
      .returning();
    if (!row) throw notFound();
    return c.json(dto(row), 201);
  })
  .delete("/:id", async (c) => {
    const rows = await c.var.deps.db
      .delete(userUnits)
      .where(and(eq(userUnits.id, idParam(c)), eq(userUnits.userId, c.var.user.id)))
      .returning({ id: userUnits.id });
    if (rows.length === 0) throw notFound();
    return c.json({ ok: true });
  });
