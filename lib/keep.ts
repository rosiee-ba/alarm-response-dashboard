'use client';
/* UI state that survives leaving a page and coming back (Rosie 2026-12-08): open deep dives, chart toggles and picks.
   Held in memory for the browser tab only; a page reload starts fresh. Each key must be unique across the app. */
import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

const store = new Map<string, unknown>();

export function useKeep<T>(key: string, init: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(() => (store.has(key) ? (store.get(key) as T) : typeof init === 'function' ? (init as () => T)() : init));
  const set = useCallback((a: SetStateAction<T>) => setV((p) => {
    const n = typeof a === 'function' ? (a as (p: T) => T)(p) : a;
    store.set(key, n);
    return n;
  }), [key]);
  return [v, set];
}
