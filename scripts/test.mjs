import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

// Windows can start a shell in "d:\" while the disk says "D:\". Vitest then loads twice and fails.
const cwd = realpathSync.native(process.cwd());
const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(run.status ?? 1);
