import { existsSync } from "node:fs";

/** Reads .env for local commands. Vercel sets these itself. */
export function loadEnv(): void {
  if (existsSync(".env")) process.loadEnvFile(".env");
}
