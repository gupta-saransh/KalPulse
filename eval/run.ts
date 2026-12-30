import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createAnalyser } from "../server/ai/analyse-meal.js";
import { loadEnv } from "../scripts/lib/env.js";

/**
 * Compares models on weighed meals.
 * eval/photos/ holds the JPEG photos and meals.csv with filename, description, true_kcal.
 * Usage: npm run eval -- claude-haiku-5-5 claude-sonnet-5-6
 * This calls the paid API: twice per photo and model, with and without the description.
 */
const FOLDER = "eval/photos";
/** Dollars per million tokens. Check these against the current price list. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
};
/** Dollars per web search, on top of tokens. */
const PRICE_PER_SEARCH = 0.01;
const AT_ONCE = 3;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    rows.at(-1)?.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[++i];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") endCell();
    else if (ch === "\n") {
      endCell();
      rows.push([]);
    } else if (ch !== "\r" && ch !== "\uFEFF") cell += ch;
  }
  endCell();
  return rows.filter((r) => r.some(Boolean));
}

loadEnv();
const csv = path.join(FOLDER, "meals.csv");
if (!process.env.ANTHROPIC_API_KEY || !existsSync(csv)) {
  console.error(`This needs ANTHROPIC_API_KEY in .env, and ${csv} with the columns filename,description,true_kcal.`);
  process.exit(1);
}
const [head = [], ...rows] = parseCsv(await readFile(csv, "utf8"));
const at = (name: string) => head.map((h) => h.toLowerCase()).indexOf(name);
const meals = rows.map((r) => ({
  file: r[at("filename")] ?? "",
  description: r[at("description")] ?? "",
  truth: Number(r[at("true_kcal")]),
}));
const broken = meals.filter((m) => !m.file || !(m.truth > 0));
if (meals.length === 0 || broken.length > 0) {
  console.error(`Check ${csv}. ${broken.length} rows have no filename or no true_kcal.`);
  process.exit(1);
}

const models = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (models.length === 0) models.push(process.env.AI_MODEL || "claude-haiku-5-5");
const jobs = models.flatMap((model) => [true, false].flatMap((words) => meals.map((meal) => ({ model, words, meal }))));
console.log(`${jobs.length} paid calls: ${meals.length} meals, ${models.length} models, with and without descriptions.`);

const results: { model: string; words: boolean; file: string; truth: number; guess: number | null; input: number; output: number; searches: number }[] = [];
const queue = [...jobs];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { model, words, meal } = job;
      const base = { model, words, file: meal.file, truth: meal.truth };
      try {
        const photo = new Uint8Array(await readFile(path.join(FOLDER, path.basename(meal.file))));
        const { meal: ai, usage } = await createAnalyser({ model })({
          photos: [photo], description: words ? meal.description : "", mealType: "lunch", units: [], corrections: [], answer: null,
        });
        const guess = ai.items.reduce((a, i) => a + i.kcal, 0);
        results.push({ ...base, guess, input: usage.inputTokens, output: usage.outputTokens, searches: usage.webSearches });
      } catch (error) {
        console.error(`${model}, ${meal.file}: ${error instanceof Error ? error.message.split("\n")[0] : "failed"}`);
        results.push({ ...base, guess: null, input: 0, output: 0, searches: 0 });
      }
    }
  }),
);

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.table(
  models.flatMap((model) =>
    [true, false].map((words) => {
      const mine = results.filter((r) => r.model === model && r.words === words);
      const ok = mine.filter((r): r is typeof r & { guess: number } => r.guess !== null);
      const price = PRICES[model];
      const cost = price && ok.length ? mean(ok.map((r) => (r.input * price.input + r.output * price.output) / 1e6 + r.searches * PRICE_PER_SEARCH)) : null;
      return {
        model,
        description: words ? "yes" : "no",
        meals: ok.length,
        failed: mine.length - ok.length,
        "average error %": ok.length ? Math.round(mean(ok.map((r) => Math.abs(r.guess - r.truth) / r.truth)) * 100) : "",
        "lean %": ok.length ? Math.round(mean(ok.map((r) => (r.guess - r.truth) / r.truth)) * 100) : "",
        "$ per meal": cost === null ? "price not known" : cost.toFixed(5),
      };
    }),
  ),
);
await mkdir("eval/results", { recursive: true });
const out = `eval/results/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
await writeFile(out, JSON.stringify(results, null, 2));
console.log(`Every answer is in ${out}`);
