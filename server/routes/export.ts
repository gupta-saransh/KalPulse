import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { notFound } from "../http.js";
import { CSV_FILES, exportFor, toCsv } from "../services/export.js";

export const exportRoutes = new Hono<AppEnv>().get("/:file", async (c) => {
  const name = c.req.param("file");
  const table = CSV_FILES.find((f) => `${f}.csv` === name);
  if (!table && name !== "kalpulse.json") throw notFound();
  const data = await exportFor(c.var.deps.db, c.var.user.id);
  c.header("Content-Disposition", `attachment; filename="${name}"`);
  if (!table) return c.json(data);
  // The mark at the start tells Excel the file is UTF-8.
  return c.body(`\uFEFF${toCsv(data, table)}`, 200, { "Content-Type": "text/csv; charset=utf-8" });
});
