import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

const errorBody = z.record(z.string(), z.union([z.string(), z.array(z.string())]));

function csrfToken(): string {
  return /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie)?.[1] ?? "";
}

function toError(status: number, body: unknown): ApiError {
  if (status === 401) return new ApiError(status, "You are not logged in. Log in and try again.");
  if (status === 429) return new ApiError(status, "Too many tries. Wait a little and try again.");
  const parsed = errorBody.safeParse(body);
  const fields: Record<string, string> = {};
  let message = "";
  for (const [key, value] of Object.entries(parsed.success ? parsed.data : {})) {
    const text = Array.isArray(value) ? value.join(" ") : value;
    if (key === "detail" || key === "non_field_errors") message = text;
    else fields[key] = text;
  }
  if (!message) {
    message = Object.keys(fields).length ? "Please fix the fields marked below." : "Something went wrong. Please try again.";
  }
  return new ApiError(status, message, fields);
}

// The account this tab last showed. The session is shared by all tabs, so the server is told and
// refuses a write if someone else has logged in since.
let shownUser: number | undefined;
export const getShownUser = () => shownUser;
export function setShownUser(id: number): void {
  shownUser = id;
}

export type RequestOptions = { method?: string; json?: unknown; form?: FormData; signal?: AbortSignal };

export async function request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", json, form, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    headers["X-CSRFToken"] = csrfToken();
    // Logging in and out are about the session itself, whoever it belongs to.
    if (shownUser !== undefined && !path.startsWith("auth/")) headers["X-Shown-User"] = String(shownUser);
  }
  if (json !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers,
      body: form ?? (json === undefined ? undefined : JSON.stringify(json)),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  let body: unknown;
  try {
    body = response.status === 204 ? undefined : await response.json();
  } catch {
    body = undefined;
  }
  if (!response.ok) throw toError(response.status, body);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(response.status, "The server sent an unexpected reply.");
  return parsed.data;
}
