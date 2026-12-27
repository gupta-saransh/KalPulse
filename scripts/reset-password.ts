import { eq } from "drizzle-orm";
import { createInterface } from "node:readline";
import { createDb } from "../server/db/client.js";
import { withTx } from "../server/db/retry.js";
import { sessions, users } from "../server/db/schema.js";
import { hashPassword, passwordProblem } from "../server/lib/password.js";
import { loadEnv } from "./lib/env.js";

/** Sets a new password and signs that person out everywhere. */
function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const quiet = rl as unknown as { _writeToOutput: (text: string) => void };
      quiet._writeToOutput = (text) => {
        if (text.includes(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

loadEnv();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set in .env");
const db = createDb(process.env.DATABASE_URL, 1);
try {
  const email = (await ask("Email: ")).trim().toLowerCase();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (!user) throw new Error("No account has that email.");
  const password = await ask("New password (12 characters or more, not shown): ", true);
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if ((await ask("Again: ", true)) !== password) throw new Error("The two passwords are different.");
  const passwordHash = await hashPassword(password);
  await withTx(db, async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
  });
  console.log("Password changed. That person is signed out on every device.");
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : "Failed.");
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
