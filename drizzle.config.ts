import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "cockroach",
  schema: "./server/db/schema.ts",
  out: "./drizzle",
});
