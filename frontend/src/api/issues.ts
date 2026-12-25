import { request } from "./client";
import { fixSchema, issueSchema, pageSchema, replySchema, supportSchema } from "./schemas";

export type FeedFilters = { sort: "top" | "new"; status: string; category: string; q: string };

export function listIssues(filters: FeedFilters, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ sort: filters.sort, page: String(page) });
  for (const key of ["status", "category", "q"] as const) if (filters[key]) params.set(key, filters[key]);
  return request(`issues/?${params}`, pageSchema(issueSchema), { signal });
}

export const getIssue = (id: number, signal?: AbortSignal) => request(`issues/${id}/`, issueSchema, { signal });

function toForm(values: Record<string, string | File | undefined>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) form.append(key, value);
  return form;
}

export const createIssue = (values: Record<string, string | File | undefined>) =>
  request("issues/", issueSchema, { method: "POST", form: toForm(values) });

export const setSupport = (id: number, on: boolean) =>
  request(`issues/${id}/support/`, supportSchema, { method: on ? "PUT" : "DELETE" });

export const listReplies = (id: number, page: number, signal?: AbortSignal) =>
  request(`issues/${id}/replies/?page=${page}`, pageSchema(replySchema), { signal });

export const createReply = (id: number, body: string) =>
  request(`issues/${id}/replies/`, replySchema, { method: "POST", json: { body } });

export const listFixes = (id: number, page: number, signal?: AbortSignal) =>
  request(`issues/${id}/fixes/?page=${page}`, pageSchema(fixSchema), { signal });

export const reportFix = (id: number, photo: File, note: string) =>
  request(`issues/${id}/fixes/`, fixSchema, { method: "POST", form: toForm({ photo, note }) });

export const approveFix = (id: number) => request(`fixes/${id}/approve/`, fixSchema, { method: "POST" });

export const declineFix = (id: number, reason: string) =>
  request(`fixes/${id}/decline/`, fixSchema, { method: "POST", json: { reason } });
