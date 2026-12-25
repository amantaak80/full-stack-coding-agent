import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const owner = { id: 1, username: "asha", role: "public_servant" };
const issue = {
  id: 7, title: "Deep pothole", description: "Very deep", category: "roads", location: "Station Road", status: "waiting",
  owner, created_at: "2026-12-20T10:00:00Z", photo_url: null, support_count: 3, reply_count: 0, supported_by_me: false,
};
const fix = {
  id: 9, reporter: { id: 2, username: "ravi", role: "resident" }, photo_url: "/media/photos/a.jpg", note: "Filled it",
  decision: "pending", reason: "", created_at: "2026-12-21T10:00:00Z", decided_at: null,
};
const page = (results: unknown[]) => ({ count: results.length, next: null, previous: null, results });

type Reply = { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;
let routes: (url: string, method: string) => Reply | undefined;

function server(user: typeof owner | null, extra: typeof routes = () => undefined) {
  routes = (url, method) => {
    const special = extra(url, method);
    if (special) return special;
    if (url === "/api/auth/me/") return { body: { user } };
    if (url.startsWith("/api/issues/?")) return { body: page([issue]) };
    if (url === "/api/issues/7/") return { body: issue };
    if (url.startsWith("/api/issues/7/fixes/")) return { body: page([fix]) };
    if (url.startsWith("/api/issues/7/replies/")) return { body: page([]) };
    return undefined;
  };
}

beforeEach(() => {
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = () => {};
  window.location.hash = "";
  server(null);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const reply = await (routes(url, init?.method ?? "GET") ?? { status: 404, body: { detail: "Not found." } });
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("the feed loads, shows issues and marks roles as self-declared", async () => {
  render(<App />);
  expect(await screen.findByRole("link", { name: "Deep pothole" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Community issues" })).toBeTruthy();
  expect(screen.getByText("· self-declared")).toBeTruthy();
});

test("an empty feed says so", async () => {
  server(null, (url) => (url.startsWith("/api/issues/?") ? { body: page([]) } : undefined));
  render(<App />);
  expect(await screen.findByText("No issues yet.")).toBeTruthy();
});

test("a failed feed offers to try again", async () => {
  server(null, (url) => (url.startsWith("/api/issues/?") ? { status: 500, body: {} } : undefined));
  render(<App />);
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
});

test("a reply of the wrong shape is caught, not shown", async () => {
  server(null, (url) => (url.startsWith("/api/issues/?") ? { body: page([{ id: "x" }]) } : undefined));
  render(<App />);
  expect(await screen.findByText("The server sent an unexpected reply.")).toBeTruthy();
});

test("a slow older search does not replace a newer one", async () => {
  let release = () => {};
  const slow = new Promise<{ body: unknown }>((resolve) => {
    release = () => resolve({ body: page([{ ...issue, title: "Stale result" }]) });
  });
  server(null, (url) => (url.includes("q=old") ? slow : undefined));
  window.location.hash = "#/?q=old";
  render(<App />);
  await userEvent.clear(await screen.findByRole("searchbox"));
  expect(await screen.findByRole("link", { name: "Deep pothole" })).toBeTruthy();
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByText("Stale result")).toBeNull();
});

test("an anonymous visitor who tries to support is asked to log in", async () => {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /Support/ }));
  expect(screen.getByText("Log in to support this issue.")).toBeTruthy();
});

test("the owner can approve or decline a waiting fix", async () => {
  server(owner);
  window.location.hash = "#/issues/7";
  render(<App />);
  expect(await screen.findByRole("button", { name: "Yes, approve the fix" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "No, decline" }));
  await userEvent.click(screen.getByRole("button", { name: "Decline and reopen" }));
  expect(screen.getByText("Say why you decline.")).toBeTruthy();
});

test("someone else sees the fix but no decision buttons", async () => {
  server({ ...owner, id: 5, username: "meera" });
  window.location.hash = "#/issues/7";
  render(<App />);
  expect(await screen.findByText("Filled it")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Yes, approve the fix" })).toBeNull();
});

test("a server error about the photo appears by the photo field", async () => {
  server(owner, (url, method) =>
    method === "POST" && url === "/api/issues/" ? { status: 400, body: { photo: ["The image has too many pixels."] } } : undefined,
  );
  window.location.hash = "#/new";
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Title"), "Leak");
  await userEvent.selectOptions(screen.getByLabelText("Category"), "water");
  await userEvent.type(screen.getByLabelText("Location"), "Main road");
  await userEvent.type(screen.getByLabelText("Description"), "Water everywhere");
  const input = screen.getByLabelText("Photo (optional)");
  await userEvent.upload(input, new File(["x"], "a.jpg", { type: "image/jpeg" }));
  await userEvent.click(screen.getByRole("button", { name: "Post issue" }));
  await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  expect(screen.getByText("The image has too many pixels.")).toBeTruthy();
});

test("when the session has ended, a write says so and the page shows logged out", async () => {
  let ended = false;
  server(owner, (url, method) => {
    if (method === "PUT") {
      ended = true;
      return { status: 401, body: { detail: "Authentication credentials were not provided." } };
    }
    return ended && url === "/api/auth/me/" ? { body: { user: null } } : undefined;
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /Support/ }));
  expect(await screen.findByRole("link", { name: "Log in" })).toBeTruthy();
});

test("sign-up reports the most basic problem with each field", async () => {
  window.location.hash = "#/signup";
  render(<App />);
  await userEvent.click((await screen.findAllByRole("button", { name: "Sign up" }))[0]!);
  expect(screen.getByText("Use at least 3 characters.")).toBeTruthy();
});
