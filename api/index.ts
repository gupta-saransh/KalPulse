import { createApp } from "../server/app.js";
import type { Deps } from "../server/context.js";
import { createDeps } from "../server/deps.js";

let deps: Deps | undefined;

/** Made on the first request and kept, so the database pool is reused. */
const app = createApp(() => (deps ??= createDeps()));

export default { fetch: app.fetch };
