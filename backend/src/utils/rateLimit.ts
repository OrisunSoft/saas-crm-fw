const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;

// shortcut: counts live in this process, move them to the database to run several servers
const tries = new Map<string, number[]>();

/** Counts one try. Returns true when this key already used all its tries in the last 15 minutes. */
export function tooManyTries(key: string, limit: number): boolean {
  const since = Date.now() - WINDOW_MS;
  if (tries.size > MAX_KEYS) {
    for (const [k, times] of tries) if (times[times.length - 1] < since) tries.delete(k);
  }
  const recent = (tries.get(key) ?? []).filter((time) => time > since);
  if (recent.length >= limit) return true;
  tries.set(key, [...recent, Date.now()]);
  return false;
}

/** Takes back the last try, for a sign-in that worked. */
export function undoTry(key: string): void {
  tries.get(key)?.pop();
}

export function clearTries(key: string): void {
  tries.delete(key);
}
