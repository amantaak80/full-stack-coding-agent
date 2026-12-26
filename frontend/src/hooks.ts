import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ApiError } from "./api/client";
import type { Page, User } from "./api/schemas";

export type Session = { user: User | null; setUser: (user: User | null) => void; refresh: () => Promise<void> };

export const SessionContext = createContext<Session>({ user: null, setUser: () => {}, refresh: async () => {} });
export const useSession = () => useContext(SessionContext);

const asApiError = (error: unknown) =>
  error instanceof ApiError ? error : new ApiError(0, "Something went wrong. Please try again.");

/**
 * Loads one thing. A reply for an earlier key is dropped. Reloading, also because `refreshOn` changed,
 * keeps the old data on screen, so what a person has typed below it stays.
 */
export function useApi<T>(key: string, load: (signal: AbortSignal) => Promise<T>, refreshOn?: unknown) {
  const [state, setState] = useState<{ key: string; data?: T; error?: ApiError }>({ key: "" });
  const [tick, setTick] = useState(0);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    const controller = new AbortController();
    loader.current(controller.signal).then(
      (data) => !controller.signal.aborted && setState({ key, data }),
      (error: unknown) => !controller.signal.aborted && setState({ key, error: asApiError(error) }),
    );
    return () => controller.abort();
  }, [key, tick, refreshOn]);

  const current = state.key === key ? state : undefined;
  const setData = useCallback((data: T) => setState({ key, data }), [key]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data: current?.data, error: current?.error, loading: !current, reload, setData };
}

type ListState<T> = { key: string; items: T[]; count: number; page: number; more: boolean; error?: ApiError; moreError?: ApiError };

/** A paged list with "load more". */
export function usePaged<T extends { id: number }>(key: string, load: (page: number, signal: AbortSignal) => Promise<Page<T>>) {
  const [state, setState] = useState<ListState<T>>({ key: "", items: [], count: 0, page: 1, more: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [tick, setTick] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  const controller = useRef(new AbortController());

  useEffect(() => {
    const own = new AbortController();
    controller.current = own;
    setLoadingMore(false);
    loader.current(1, own.signal).then(
      (page) =>
        !own.signal.aborted && setState({ key, items: page.results, count: page.count, page: 1, more: !!page.next }),
      (error: unknown) =>
        !own.signal.aborted && setState({ key, items: [], count: 0, page: 1, more: false, error: asApiError(error) }),
    );
    return () => own.abort();
  }, [key, tick]);

  async function loadMore() {
    const own = controller.current;
    setLoadingMore(true);
    setState((old) => ({ ...old, moreError: undefined }));
    try {
      const page = await loader.current(state.page + 1, own.signal);
      if (own.signal.aborted) return;
      setState((old) => {
        const seen = new Set(old.items.map((item) => item.id));
        const items = [...old.items, ...page.results.filter((item) => !seen.has(item.id))];
        return { key, items, count: page.count, page: old.page + 1, more: !!page.next };
      });
    } catch (error) {
      if (!own.signal.aborted) setState((old) => ({ ...old, moreError: asApiError(error) }));
    } finally {
      if (!own.signal.aborted) setLoadingMore(false);
    }
  }

  const append = (item: T) => setState((old) => ({ ...old, items: [...old.items, item], count: old.count + 1 }));
  const reload = () => setTick((n) => n + 1);
  return { ...state, loading: state.key !== key, loadingMore, loadMore, append, reload };
}

/** A write: tracks pending and error, and re-reads the session when the server says it changed. */
export function useAction() {
  const { user, refresh } = useSession();
  // A ref, not the state: a double click arrives before the next render.
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
      // A write worked although the page shows logged out: someone logged in again in another tab.
      if (!user) await refresh().catch(() => {});
    } catch (caught) {
      const failure = asApiError(caught);
      setError(failure);
      // 401: the session ended. 403: maybe another tab logged in and the CSRF token moved.
      if (failure.status === 401 || failure.status === 403) await refresh().catch(() => {});
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const reset = useCallback(() => setError(null), []);
  return { pending, error, run, reset };
}

/**
 * For a control that replaces the one a person just used. Call `arm` on use; the element given `ref`
 * then takes the focus that was lost with the old one. Pass `preventScroll` where the page must not move
 * to it, such as below items that have just been added. Pass `stayArmed` where several controls can take
 * each other's place after one use.
 */
export function useTakeFocus({ preventScroll = false, stayArmed = false } = {}) {
  const armed = useRef(false);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element || !armed.current || document.activeElement !== document.body) return;
    armed.current = stayArmed;
    element.focus({ preventScroll });
  }, [preventScroll, stayArmed]);
  const arm = useCallback(() => {
    armed.current = true;
  }, []);
  return [ref, arm] as const;
}

/** False once the person has left, so a late reply does not pull them back. */
export function useStillHere() {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return here;
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Community issues` : "Community issues";
  }, [title]);
}
