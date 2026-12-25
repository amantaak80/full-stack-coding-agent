import { useEffect, useState } from "react";
import { z } from "zod";
import { categorySchema, statusSchema } from "./api/schemas";

const feedParams = z.object({
  sort: z.enum(["top", "new"]).catch("top"),
  status: z.union([statusSchema, z.literal("")]).catch(""),
  category: z.union([categorySchema, z.literal("")]).catch(""),
  q: z.string().max(100).catch(""),
});
export type FeedParams = z.infer<typeof feedParams>;

export type Route =
  | { page: "feed"; filters: FeedParams }
  | { page: "issue"; id: number }
  | { page: "new" }
  | { page: "login" | "signup"; next: string }
  | { page: "missing" };

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const params = Object.fromEntries(new URLSearchParams(query));
  if (path === "" || path === "/") return { page: "feed", filters: feedParams.parse(params) };
  if (path === "/new") return { page: "new" };
  if (path === "/login" || path === "/signup") {
    // Only in-app paths, so a crafted link cannot send someone elsewhere after logging in.
    const next = z.string().regex(/^\/[^/]/).or(z.literal("/")).catch("/").parse(params.next);
    return { page: path === "/login" ? "login" : "signup", next };
  }
  const issue = /^\/issues\/(\d{1,12})$/.exec(path);
  return issue ? { page: "issue", id: Number(issue[1]) } : { page: "missing" };
}

export function feedHref(filters: FeedParams): string {
  const params = new URLSearchParams();
  if (filters.sort !== "top") params.set("sort", filters.sort);
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.q) params.set("q", filters.q);
  const query = params.toString();
  return query ? `#/?${query}` : "#/";
}

export function navigate(href: string, { replace = false } = {}): void {
  if (replace) {
    window.history.replaceState(null, "", href);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = href;
  }
}

export function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    update();
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return hash;
}
