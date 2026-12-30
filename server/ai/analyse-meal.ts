import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { SYSTEM_PROMPT, userPrompt, type MealPromptInput } from "./prompt.js";

/** What the model is asked to return. Plain types, because it cannot enforce ranges. */
const modelSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.number(),
      unit: z.string(),
      grams: z.number(),
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
      confidence: z.enum(["high", "medium", "low"]),
      assumption: z.string().nullable(),
    }),
  ),
  question: z.object({ text: z.string(), options: z.array(z.string()) }).nullable(),
  note: z.string().nullable(),
});

const nonNegative = (max: number) => z.number().finite().min(0).max(max);
const shorten = (max: number) => z.string().trim().transform((s) => s.slice(0, max));

/** The stricter check on what came back. */
export const aiMealSchema = z.object({
  items: z
    .array(
      z.object({
        name: shorten(120).pipe(z.string().min(1)),
        quantity: z.number().finite().positive().max(1000),
        unit: shorten(40).pipe(z.string().min(1)),
        grams: nonNegative(10_000),
        kcal: nonNegative(10_000),
        protein_g: nonNegative(1000),
        carbs_g: nonNegative(2000),
        fat_g: nonNegative(1000),
        confidence: z.enum(["high", "medium", "low"]),
        assumption: shorten(200).nullable(),
      }),
    )
    .max(40),
  question: z
    .object({ text: shorten(300), options: z.array(shorten(60)).max(6) })
    .nullable()
    .transform((q) => (q && q.text && q.options.length >= 2 ? { ...q, options: q.options.slice(0, 4) } : null)),
  note: shorten(300).nullable(),
});
export type AiMeal = z.infer<typeof aiMealSchema>;

export interface AnalyseResult {
  meal: AiMeal;
  model: string;
  usage: { inputTokens: number; outputTokens: number; webSearches: number };
}

export type Analyser = (input: Omit<MealPromptInput, "photoCount"> & { photos: Uint8Array[] }) => Promise<AnalyseResult>;

/** Each search costs about one cent. The prompt limits it to branded and restaurant food. */
const MAX_SEARCHES = 2;

export const aiModelId = () => process.env.AI_MODEL || "claude-haiku-5-5";
export const aiAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY);

export function createAnalyser(options: { model?: string; effort?: "low" | "medium" | "high" } = {}): Analyser {
  return async ({ photos, ...input }) => {
    const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = options.model ?? aiModelId();
    const usage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
    // One limit for both attempts, inside the 60 seconds Vercel allows.
    const abortSignal = AbortSignal.timeout(50_000);
    let canSearch = true;
    let lastError: unknown;

    // One retry: when the answer does not pass validation, or without web search when the
    // request fails, so an estimate never depends on search being available.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await generateText({
          model: anthropic(model),
          output: Output.object({ schema: modelSchema }),
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                ...photos.map((data) => ({ type: "file" as const, mediaType: "image/jpeg", data })),
                { type: "text" as const, text: userPrompt({ ...input, photoCount: photos.length }) },
              ],
            },
          ],
          ...(canSearch ? { tools: { web_search: anthropic.tools.webSearch_20250305({ maxUses: MAX_SEARCHES }) } } : {}),
          maxOutputTokens: 8000,
          maxRetries: 1,
          abortSignal,
          providerOptions: { anthropic: { effort: options.effort ?? "medium" } },
        });
        usage.inputTokens += result.usage.inputTokens ?? 0;
        usage.outputTokens += result.usage.outputTokens ?? 0;
        usage.webSearches += result.toolCalls.length;
        return { meal: aiMealSchema.parse(result.output), model, usage };
      } catch (error) {
        lastError = error;
        const name = error instanceof Error ? error.name : "";
        const worthRetry = error instanceof z.ZodError || /NoObjectGenerated|NoOutputGenerated/.test(name);
        const withoutSearch = canSearch && /APICallError|RetryError/.test(name);
        if (withoutSearch) canSearch = false;
        if (abortSignal.aborted || (!worthRetry && !withoutSearch)) break;
      }
    }
    throw lastError;
  };
}
