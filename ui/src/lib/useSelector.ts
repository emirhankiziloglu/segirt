import { useCallback, useRef, useSyncExternalStore } from 'react';

/**
 * Reads a slice of an external store. The selected value is cached per store state, and a
 * shallowly equal result keeps the previous reference, so selectors may build arrays or objects
 * (`s.list ?? []`, `.filter(...)`) without looping React or re-rendering on every store change.
 */
export function useSelector<S, T>(subscribe: (l: () => void) => () => void, get: () => S, select: (s: S) => T): T {
  const cache = useRef<{ state: S; select: (s: S) => T; value: T } | null>(null);
  const snapshot = useCallback(() => {
    const state = get();
    const c = cache.current;
    if (c && c.state === state && c.select === select) return c.value;
    const value = select(state);
    if (c && shallowEqual(c.value, value)) {
      cache.current = { state, select, value: c.value };
      return c.value;
    }
    cache.current = { state, select, value };
    return value;
  }, [get, select]);
  return useSyncExternalStore(subscribe, snapshot);
}

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}
