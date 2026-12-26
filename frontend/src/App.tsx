import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMe, logOut } from "./api/auth";
import { getShownUser, setShownUser } from "./api/client";
import type { User } from "./api/schemas";
import { Failure, FormError, Loading, Person } from "./components/ui";
import { SessionContext, useAction, useApi, useSession, useTakeFocus } from "./hooks";
import { AuthPage } from "./pages/AuthPage";
import { Feed } from "./pages/Feed";
import { IssuePage } from "./pages/IssuePage";
import { NewIssue } from "./pages/NewIssue";
import { parseRoute, useHash, type Route } from "./router";

export function App() {
  const me = useApi("me", getMe);
  const { setData } = me;
  const [switched, setSwitched] = useState(false);
  // Logging in or out here is the person's own doing, so there is nothing to tell them.
  const setUser = useCallback(
    (user: User | null) => {
      setSwitched(false);
      setData({ user });
    },
    [setData],
  );
  const refresh = useCallback(async () => {
    const next = await getMe();
    const before = getShownUser();
    if (next.user && before !== undefined && next.user.id !== before) setSwitched(true);
    setData(next);
  }, [setData]);
  const user = me.data?.user ?? null;
  useEffect(() => {
    if (user) setShownUser(user.id);
  }, [user]);
  const session = useMemo(() => ({ user, setUser, refresh }), [user, setUser, refresh]);

  const hash = useHash();
  const route = parseRoute(hash);
  // "", "#" and "#/" are all the feed: typing a first search must not count as a new page.
  const path = hash.replace(/^#\/?/, "").split("?")[0];
  const main = useRef<HTMLElement>(null);
  const lastPath = useRef(path);

  // Move focus to the new page, so keyboard and screen reader users start there.
  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    main.current?.focus();
    window.scrollTo?.(0, 0);
  }, [path]);

  return (
    <SessionContext.Provider value={session}>
      <button type="button" className="skip" onClick={() => main.current?.focus()}>
        Skip to content
      </button>
      <Header ready={!me.loading} switched={switched} />
      <main ref={main} tabIndex={-1} data-region>
        {me.loading ? (
          <Loading label="Loading…" />
        ) : me.error ? (
          <Failure message={me.error.message} onRetry={me.reload} />
        ) : (
          <Screen key={path} route={route} />
        )}
      </main>
    </SessionContext.Provider>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.page) {
    case "feed":
      return <Feed filters={route.filters} />;
    case "issue":
      return <IssuePage id={route.id} />;
    case "new":
      return <NewIssue />;
    case "login":
    case "signup":
      return <AuthPage key={route.page} mode={route.page} next={route.next} />;
    case "missing":
      return (
        <div className="state empty">
          <h1>Page not found</h1>
          <a href="#/">Back to all issues</a>
        </div>
      );
  }
}

function Header({ ready, switched }: { ready: boolean; switched: boolean }) {
  const { user, setUser, refresh } = useSession();
  const action = useAction();
  const [loginLink, loggingOut] = useTakeFocus();
  return (
    <header>
      <div className="bar">
        <a className="brand" href="#/">
          <span className="logo" aria-hidden="true">
            ▲
          </span>
          Community issues
        </a>
        <nav aria-label="Main">
          <a className="button" href="#/new">
            Report an issue
          </a>
          {ready && !user && (
            <>
              <a className="button secondary" href="#/login" ref={loginLink}>
                Log in
              </a>
              <a className="button secondary" href="#/signup">
                Sign up
              </a>
            </>
          )}
        </nav>
        {user && (
          <span className="account">
            <Person user={user} />
            <button
              type="button"
              className="button secondary"
              aria-disabled={action.pending}
              onClick={() =>
                void action.run(async () => {
                  await logOut();
                  loggingOut();
                  setUser(null);
                  await refresh();
                })
              }
            >
              Log out
            </button>
          </span>
        )}
      </div>
      {switched && user && (
        <p className="switched" role="alert">
          This browser is now logged in as {user.username}, from another tab.
        </p>
      )}
      <FormError error={action.error} />
    </header>
  );
}
