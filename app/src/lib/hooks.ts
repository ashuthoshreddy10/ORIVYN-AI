import { useCallback, useEffect, useRef, useState } from 'react';
import type { Repo } from '@core/repo';
import type { Kind } from '@core/schema';
import { useNavigation, usePreventRemove } from 'expo-router';
import { getRepo, trouble } from './app';

/** Runs a read now and again whenever one of the given kinds changes. Undefined until the first result. */
export function useQuery<T>(read: (repo: Repo) => Promise<T>, kinds: Kind[], deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>();
  const latest = useRef(0), key = JSON.stringify([kinds, deps]);
  // `read` is a new function on every render; the caller names what it depends on instead.
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  const stable = useCallback(read, [key]);
  useEffect(() => {
    const repo = getRepo();
    let live = true, timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => { timer = null; const n = ++latest.current; stable(repo).then((v) => { if (live && n === latest.current) setValue(v); }, (e) => trouble(`reading ${kinds.join(', ')}`, e)); };
    run();
    const off = repo.subscribe((changed) => { if (!timer && kinds.some((k) => changed.has(k))) timer = setTimeout(run, 60); });
    return () => { live = false; if (timer) clearTimeout(timer); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stable]);
  return value;
}

/** Re-renders on the minute, so "due today" does not go stale on an open screen. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

/**
 * Keeps a screen open while something on it is unsaved. `ask` decides what happens on an attempt to leave.
 * Returned `leave` lifts the guard first and only then runs the navigation, which the guard would otherwise catch again.
 */
export function useLeaveGuard(active: boolean, ask: (leave: () => void) => void): (go: () => void) => void {
  const nav = useNavigation(), [go, setGo] = useState<(() => void) | null>(null);
  const leave = useCallback((fn: () => void) => setGo(() => fn), []);
  usePreventRemove(active && !go, ({ data }) => ask(() => leave(() => nav.dispatch(data.action))));
  useEffect(() => { if (go) go(); }, [go]);
  return leave;
}
