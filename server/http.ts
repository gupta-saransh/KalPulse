import type { Context } from "hono";
import { z } from "zod";

type Status = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 502 | 503;

/** An error that is safe to show to the user. */
export class ApiError extends Error {
  constructor(
    readonly status: Status,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new ApiError(404, "not_found", "That entry is not here any more.");
export const badInput = (message: string) => new ApiError(400, "bad_input", message);

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
  throw badInput(`${issue?.message ?? "That input is not valid."}${where}`);
}

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    throw badInput("The request was not valid JSON.");
  }
  return parse(schema, json);
}

const uuid = z.uuid();

/** An ID that is not a UUID cannot exist, so it reads as not found. */
export function idParam(c: Context, name = "id"): string {
  const result = uuid.safeParse(c.req.param(name));
  if (!result.success) throw notFound();
  return result.data;
}
