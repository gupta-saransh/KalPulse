export class ApiFail extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Set by the app, so any request can send the user back to the login screen. */
let onSignedOut: () => void = () => undefined;
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler;
};

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: body !== undefined && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiFail(0, "offline", "No connection. Check your signal and try again.");
  }
  if (res.ok) return res;
  const problem = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  const fail = new ApiFail(
    res.status,
    problem?.error?.code ?? "server_error",
    problem?.error?.message ?? "Something went wrong here. Try again.",
  );
  if (fail.code === "signed_out") onSignedOut();
  throw fail;
}

const json = async <T>(method: string, path: string, body?: unknown) => (await call(method, path, body)).json() as Promise<T>;

export const api = {
  get: <T>(path: string) => json<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => json<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => json<T>("PUT", path, body),
  del: <T>(path: string) => json<T>("DELETE", path),
  blob: async (path: string) => (await call("GET", path)).blob(),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiFail ? error.message : "Something went wrong here. Try again.";
