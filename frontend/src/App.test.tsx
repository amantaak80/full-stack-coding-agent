import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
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

test("typing a first search from the bare address keeps the search box and its focus", async () => {
  render(<App />);
  const box = await screen.findByRole("searchbox");
  await userEvent.type(box, "pot");
  await waitFor(() => expect(window.location.hash).toBe("#/?q=pot"));
  await userEvent.keyboard("hole");
  expect(screen.getByRole("searchbox")).toBe(box);
  expect(document.activeElement).toBe(box);
  expect((box as HTMLInputElement).value).toBe("pothole");
});

/** A server whose session ends on the first POST. */
function sessionEndsOnPost(user: typeof owner) {
  let ended = false;
  server(user, (url, method) => {
    if (method === "POST") {
      ended = true;
      return { status: 401, body: { detail: "Authentication credentials were not provided." } };
    }
    if (url === "/api/issues/7/") return { body: { ...issue, status: ended ? "open" : issue.status } };
    return ended && url === "/api/auth/me/" ? { body: { user: null } } : undefined;
  });
}

const notLoggedIn = "You are not logged in. Log in and try again.";

test("a reply survives the session ending, with the reason on screen", async () => {
  sessionEndsOnPost(owner);
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Add a reply"), "Still there today");
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  expect((await screen.findAllByRole("link", { name: "Sign up" })).length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Add a reply").value).toBe("Still there today");
  expect(screen.getByText(notLoggedIn)).toBeTruthy();
});

test("a fix report survives the session ending, with the reason on screen", async () => {
  server({ ...owner, id: 5 }, (url) => (url === "/api/issues/7/" ? { body: { ...issue, status: "open" } } : undefined));
  const loggedIn = routes;
  let ended = false;
  routes = (url, method) => {
    if (method === "POST") {
      ended = true;
      return { status: 401, body: {} };
    }
    return ended && url === "/api/auth/me/" ? { body: { user: null } } : loggedIn(url, method);
  };
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "This is fixed: add a photo" }));
  await userEvent.upload(screen.getByLabelText("Photo of the result"), new File(["x"], "a.jpg", { type: "image/jpeg" }));
  await userEvent.type(screen.getByLabelText("Note (optional)"), "Filled this morning");
  await userEvent.click(screen.getByRole("button", { name: "Send to the owner" }));
  expect((await screen.findAllByRole("link", { name: "Sign up" })).length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Note (optional)").value).toBe("Filled this morning");
  expect(screen.getByText(notLoggedIn)).toBeTruthy();
});

test("a decline reason survives the session ending", async () => {
  sessionEndsOnPost(owner);
  const special = routes;
  // The issue stays waiting here: only the session is gone.
  routes = (url, method) => (method === "GET" && url === "/api/issues/7/" ? { body: issue } : special(url, method));
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "No, decline" }));
  await userEvent.type(screen.getByLabelText("What is still wrong?"), "Half done");
  await userEvent.click(screen.getByRole("button", { name: "Decline and reopen" }));
  expect((await screen.findAllByRole("link", { name: "Sign up" })).length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByLabelText<HTMLTextAreaElement>("What is still wrong?").value).toBe("Half done");
  expect(screen.getByText(notLoggedIn)).toBeTruthy();
});

test("a failed load more keeps the list and retries only that page", async () => {
  const asked: string[] = [];
  let broken = true;
  server(null, (url) => {
    if (!url.startsWith("/api/issues/?")) return undefined;
    asked.push(url);
    if (!url.includes("page=2")) return { body: { ...page([issue]), count: 2, next: "/api/issues/?page=2" } };
    return broken ? { status: 500, body: {} } : { body: page([{ ...issue, id: 8, title: "Broken lamp" }]) };
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByRole("link", { name: "Deep pothole" })).toBeTruthy();
  broken = false;
  asked.length = 0;
  await userEvent.click(retry);
  expect(await screen.findByRole("link", { name: "Broken lamp" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Deep pothole" })).toBeTruthy();
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("page=2");
});


const openIssue = { ...issue, status: "open" };
const someoneElse = { ...owner, id: 5, username: "meera" };
const openForm = () => screen.findByRole("button", { name: "This is fixed: add a photo" });
const photoFile = () => new File(["x"], "a.jpg", { type: "image/jpeg" });
const showsOpenIssue: typeof routes = (url) => (url === "/api/issues/7/" ? { body: openIssue } : undefined);

test("cancelling the report form drops its errors and what was chosen, and keeps the focus", async () => {
  server(someoneElse, showsOpenIssue);
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await openForm());
  expect(document.activeElement).toBe(screen.getByLabelText("Photo of the result"));
  await userEvent.type(screen.getByLabelText("Note (optional)"), "Half");
  await userEvent.click(screen.getByRole("button", { name: "Send to the owner" }));
  expect(screen.getByText("Add a photo.")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(await openForm());
  await userEvent.click(await openForm());
  expect(screen.queryByText("Add a photo.")).toBeNull();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Note (optional)").value).toBe("");
});

test("cancelling a decline drops its error and reason, and keeps the focus", async () => {
  server(owner);
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "No, decline" }));
  await userEvent.type(screen.getByLabelText("What is still wrong?"), "   ");
  await userEvent.click(screen.getByRole("button", { name: "Decline and reopen" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "No, decline" }));
  await userEvent.click(screen.getByRole("button", { name: "No, decline" }));
  expect(screen.queryByText("Say why you decline.")).toBeNull();
  expect(screen.getByLabelText<HTMLTextAreaElement>("What is still wrong?").value).toBe("");
});

test("a second fix report says that it was not sent", async () => {
  const scrolled: Element[] = [];
  HTMLElement.prototype.scrollIntoView = function () {
    scrolled.push(this);
  };
  let taken = false;
  server(someoneElse, (url, method) => {
    if (method === "POST") {
      taken = true;
      return { status: 409, body: { detail: "This issue is not open, so it cannot take a new fix report." } };
    }
    return url === "/api/issues/7/" ? { body: { ...issue, status: taken ? "waiting" : "open" } } : undefined;
  });
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await openForm());
  await userEvent.upload(screen.getByLabelText("Photo of the result"), photoFile());
  await userEvent.click(screen.getByRole("button", { name: "Send to the owner" }));
  const message = await screen.findByText("This was already reported fixed, so your photo and note were not sent.");
  expect(screen.queryByRole("button", { name: "Send to the owner" })).toBeNull();
  expect(document.activeElement).toBe(message);
  expect(scrolled).toContain(message);
});

test("after a fix report is sent, focus is on the fix reports", async () => {
  let sent = false;
  server(someoneElse, (url, method) => {
    if (method === "POST") {
      sent = true;
      return { status: 201, body: fix };
    }
    return url === "/api/issues/7/" ? { body: { ...issue, status: sent ? "waiting" : "open" } } : undefined;
  });
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.click(await openForm());
  await userEvent.upload(screen.getByLabelText("Photo of the result"), photoFile());
  await userEvent.click(screen.getByRole("button", { name: "Send to the owner" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Send to the owner" })).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Fix reports" }));
});

test("the notice about a new reply goes away once all replies are shown", async () => {
  const reply = (id: number) => ({ id, author: owner, body: `reply ${id}`, created_at: issue.created_at });
  server(owner, (url, method) => {
    if (!url.startsWith("/api/issues/7/replies/")) return undefined;
    if (method === "POST") return { status: 201, body: reply(3) };
    if (url.includes("page=2")) return { body: { ...page([reply(2), reply(3)]), count: 3 } };
    return { body: { ...page([reply(1)]), count: 3, next: "/api/issues/7/replies/?page=2" } };
  });
  window.location.hash = "#/issues/7";
  render(<App />);
  await screen.findByText("reply 1");
  await userEvent.type(screen.getByLabelText("Add a reply"), "reply 3");
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  expect(await screen.findByText(/show more replies to see it/)).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Post reply" }));
  await userEvent.click(screen.getByRole("button", { name: "Show more replies" }));
  await screen.findByText("reply 3", { selector: "p" });
  expect(screen.queryByText(/show more replies to see it/)).toBeNull();
  expect(document.activeElement).toBe(screen.getByText("That is everything."));
});

test("a pending button keeps the focus and sends once", async () => {
  let release = () => {};
  const slow = new Promise<{ body: unknown }>((resolve) => {
    release = () => resolve({ body: { support_count: 4, supported_by_me: true } });
  });
  let sent = 0;
  server(owner, (_url, method) => (method === "PUT" ? (sent++, slow) : undefined));
  render(<App />);
  const button = await screen.findByRole<HTMLButtonElement>("button", { name: /Support/ });
  await userEvent.dblClick(button);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.disabled).toBe(false);
  release();
  await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));
  expect(sent).toBe(1);
  expect(document.activeElement).toBe(button);
});

test("try again leaves focus in the part of the page it belongs to", async () => {
  let broken = true;
  server(null, (url) => (url.startsWith("/api/issues/?") && broken ? { status: 500, body: {} } : undefined));
  render(<App />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  broken = false;
  await userEvent.click(retry);
  await screen.findByRole("link", { name: "Deep pothole" });
  expect(document.activeElement).toBe(document.querySelector(".results"));
});

/** A feed of two pages with one issue on each. The first `failures` requests for page 2 fail. */
function twoPages(failures = 0) {
  server(null, (url) => {
    if (!url.startsWith("/api/issues/?")) return undefined;
    if (!url.includes("page=2")) return { body: { ...page([issue]), count: 2, next: "/api/issues/?page=2" } };
    if (failures-- > 0) return { status: 500, body: {} };
    return { body: page([{ ...issue, id: 8, title: "Broken lamp" }]) };
  });
  render(<App />);
}

test("the last load more keeps focus without scrolling past the new items", async () => {
  twoPages();
  const more = await screen.findByRole("button", { name: "Load more" });
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await userEvent.click(more);
  const end = await screen.findByText("That is everything.");
  expect(document.activeElement).toBe(end);
  const call = focus.mock.contexts.indexOf(end);
  expect(focus.mock.calls[call]).toEqual([{ preventScroll: true }]);
  focus.mockRestore();
});

test("after trying a failed next page again, focus is on the end line, not back at the start", async () => {
  twoPages(1);
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("That is everything.")).toBe(document.activeElement);
});

test("a next page that fails twice keeps focus on try again, then on the end line", async () => {
  twoPages(2);
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  const first = await screen.findByRole("button", { name: "Try again" });
  await userEvent.click(first);
  const second = await waitFor(() => {
    const button = screen.getByRole("button", { name: "Try again" });
    expect(button).not.toBe(first);
    return button;
  });
  expect(document.activeElement).toBe(second);
  await userEvent.click(second);
  expect(await screen.findByText("That is everything.")).toBe(document.activeElement);
});

test("after trying a failed middle page again, focus is on load more", async () => {
  let broken = true;
  server(null, (url) => {
    if (!url.startsWith("/api/issues/?")) return undefined;
    const second = url.includes("page=2");
    if (second && broken) return { status: 500, body: {} };
    const shown = second ? { ...issue, id: 8, title: "Broken lamp" } : issue;
    return { body: { ...page([shown]), count: 3, next: "/api/issues/?page=more" } };
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  const retry = await screen.findByRole("button", { name: "Try again" });
  broken = false;
  await userEvent.click(retry);
  await screen.findByRole("link", { name: "Broken lamp" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Load more" }));
});

test("after logging out, focus is on the log in link", async () => {
  let out = false;
  server(owner, (url, method) => {
    if (method === "POST") {
      out = true;
      return { status: 200, body: undefined };
    }
    return out && url === "/api/auth/me/" ? { body: { user: null } } : undefined;
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
  expect(await screen.findByRole("link", { name: "Log in" })).toBe(document.activeElement);
});

test("a write that works after logging in elsewhere shows the person as logged in again", async () => {
  let posts = 0;
  server(owner, (url, method) => {
    if (method === "POST") {
      posts++;
      return posts === 1
        ? { status: 401, body: {} }
        : { status: 201, body: { id: 3, author: owner, body: "Again", created_at: issue.created_at } };
    }
    return posts === 1 && url === "/api/auth/me/" ? { body: { user: null } } : undefined;
  });
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Add a reply"), "Again");
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  expect(await screen.findByRole("link", { name: "Log in" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  expect(await screen.findByRole("button", { name: "Log out" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
});

test("a chosen file that is not a picture shows no broken preview", async () => {
  server(owner);
  window.location.hash = "#/new";
  render(<App />);
  await userEvent.upload(await screen.findByLabelText("Photo (optional)"), photoFile());
  fireEvent.error(screen.getByAltText("The photo you chose"));
  expect(screen.queryByAltText("The photo you chose")).toBeNull();
});

/** The session of a browser whose other tab can log someone else in. Writes are checked as the server does. */
function sharedSession() {
  const session = { user: owner, sent: [] as (string | undefined)[] };
  server(owner, (url, method) => {
    if (url === "/api/auth/me/") return { body: { user: session.user } };
    if (method === "GET") return undefined;
    const shown = session.sent.at(-1);
    if (shown !== undefined && shown !== String(session.user.id)) {
      return { status: 403, body: { detail: `This browser is now logged in as ${session.user.username}, so nothing was sent.` } };
    }
    return { status: 201, body: { id: 3, author: session.user, body: "Mine", created_at: issue.created_at } };
  });
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (init?.method !== "GET") session.sent.push(new Headers(init?.headers).get("X-Shown-User") ?? undefined);
    return answer(url, init);
  });
  return session;
}

test("a write from a tab that shows another account is refused, and the tab says who is logged in", async () => {
  const session = sharedSession();
  window.location.hash = "#/issues/7";
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Add a reply"), "Mine");
  session.user = someoneElse;
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  expect(await screen.findByText("This browser is now logged in as meera, so nothing was sent.")).toBeTruthy();
  expect(await screen.findByText("This browser is now logged in as meera, from another tab.")).toBeTruthy();
  expect(screen.queryByText("asha")?.closest("header")).toBeFalsy();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Add a reply").value).toBe("Mine");
  expect(session.sent).toEqual([String(owner.id)]);

  // Sending again, with the new name on screen, is the person's choice.
  await userEvent.click(screen.getByRole("button", { name: "Post reply" }));
  await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Add a reply").value).toBe(""));
  expect(session.sent.at(-1)).toBe(String(someoneElse.id));
});

/** Holds back the reply to one POST until `release` is called. */
function slowPost(path: string, body: unknown) {
  let release = () => {};
  const slow = new Promise<{ status: number; body: unknown }>((resolve) => {
    release = () => resolve({ status: 201, body });
  });
  server(path === "/api/issues/" ? owner : null, (url, method) => (method === "POST" && url === path ? slow : undefined));
  return () => release();
}

async function postSlowly() {
  const release = slowPost("/api/issues/", issue);
  window.location.hash = "#/new";
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Title"), "Leak");
  await userEvent.selectOptions(screen.getByLabelText("Category"), "water");
  await userEvent.type(screen.getByLabelText("Location"), "Main road");
  await userEvent.type(screen.getByLabelText("Description"), "Water everywhere");
  await userEvent.click(screen.getByRole("button", { name: "Post issue" }));
  return release;
}

test("a post goes to the new issue", async () => {
  const release = await postSlowly();
  release();
  await waitFor(() => expect(window.location.hash).toBe("#/issues/7"));
});

test("a slow post does not pull back someone who has left the form", async () => {
  const release = await postSlowly();
  await userEvent.click(screen.getByRole("link", { name: /Community issues/ }));
  await screen.findByRole("searchbox");
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(window.location.hash).toBe("#/");
});

/** jsdom has no layout: notes each time a button is scrolled to, and what the page said at that moment. */
function watchScrolls() {
  const scrolls: { button: Element; options: unknown; page: string }[] = [];
  HTMLElement.prototype.scrollIntoView = function (options) {
    if (this instanceof HTMLButtonElement) scrolls.push({ button: this, options, page: document.body.textContent ?? "" });
  };
  return scrolls;
}

/** Writes a reply and sends it with the keyboard. The server's answer waits for `release`. */
async function replyByKeyboard() {
  let release = () => {};
  const slow = new Promise<{ status: number; body: unknown }>((resolve) => {
    release = () => resolve({ status: 201, body: { id: 3, author: owner, body: "On its way", created_at: issue.created_at } });
  });
  server(owner, (_url, method) => (method === "POST" ? slow : undefined));
  window.location.hash = "#/issues/7";
  render(<App />);
  const box = await screen.findByLabelText<HTMLTextAreaElement>("Add a reply");
  await userEvent.type(box, "On its way");
  const button = screen.getByRole("button", { name: "Post reply" });
  button.focus();
  await userEvent.keyboard("{Enter}");
  return { box, button, release: () => release() };
}

test("a reply posted by keyboard keeps the focused button in the window below it", async () => {
  const scrolls = watchScrolls();
  const { button, release } = await replyByKeyboard();
  release();
  await screen.findByText("On its way", { selector: "p" });
  await waitFor(() => expect(button.textContent).toBe("Post reply"));
  expect(document.activeElement).toBe(button);
  expect(scrolls.at(-1)?.button === button).toBe(true);
  expect(scrolls.at(-1)?.options).toEqual({ block: "nearest" });
  expect(scrolls.at(-1)?.page).toContain("Replies (1)");
});

test("the page is not moved back to a button the person has left", async () => {
  const scrolls = watchScrolls();
  const { box, release } = await replyByKeyboard();
  box.focus();
  const before = scrolls.length;
  release();
  await screen.findByText("On its way", { selector: "p" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Post reply" })).toBeTruthy());
  expect(scrolls.length).toBe(before);
});

test("errors that appear above a focused send button keep it in the window", async () => {
  const scrolls = watchScrolls();
  server(owner);
  window.location.hash = "#/new";
  render(<App />);
  const button = await screen.findByRole("button", { name: "Post issue" });
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(document.activeElement).toBe(button);
  expect(scrolls.at(-1)?.button === button).toBe(true);
  expect(scrolls.at(-1)?.options).toEqual({ block: "nearest" });
  expect(scrolls.at(-1)?.page).toContain("Give the issue a short title.");
});
