import { afterAll, beforeAll, expect, it } from "vitest";
import { dumpAll, restoreAll, type Dump } from "../../scripts/lib/dump.js";
import { createWorld, item, PASSWORD, readyClient, type World } from "./helper.js";

let from: World;
let to: World;
beforeAll(async () => {
  [from, to] = await Promise.all([createWorld(), createWorld()]);
});
afterAll(() => Promise.all([from.close(), to.close()]));

it("puts a backup back exactly, and refuses a database in use", async () => {
  const me = await readyClient(from, "asha");
  await me.post("/meals", { eatenAt: "2026-03-10T20:00:00Z", mealType: "dinner", items: [item()] });
  const dump = JSON.parse(JSON.stringify(await dumpAll(from.db))) as Dump;
  await restoreAll(to.db, dump);
  expect(JSON.parse(JSON.stringify((await dumpAll(to.db)).tables))).toEqual(dump.tables);
  const again = to.client();
  expect((await again.post("/auth/login", { email: "asha@example.com", password: PASSWORD })).status).toBe(200);
  expect((await again.get("/day/2026-03-11")).body.totals.kcal).toBe(240);
  await expect(restoreAll(to.db, dump)).rejects.toThrow("empty");
});
