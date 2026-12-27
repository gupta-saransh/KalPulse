import { serve } from "@hono/node-server";
import { spawn } from "node:child_process";
import { createApp } from "../server/app.js";
import { createDeps } from "../server/deps.js";
import { loadEnv } from "./lib/env.js";
import { startLocalDb } from "./lib/local-db.js";

/** The API and the app together. Without DATABASE_URL, or with --local, data stays in .data on this PC. */
loadEnv();
const local = process.argv.includes("--local") || !process.env.DATABASE_URL;
const db = local ? (await startLocalDb(".data/pg")).db : undefined;
const deps = createDeps(db);
const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: createApp(() => deps).fetch, port, hostname: "127.0.0.1" });
console.log(local ? "Using the local database in .data/pg" : "Using the database in DATABASE_URL");

const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit" });
vite.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => vite.kill());
