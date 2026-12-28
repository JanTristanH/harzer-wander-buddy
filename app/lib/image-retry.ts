import { onlineManager } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

// A failed image is asked for again only after these pauses; the last one repeats.
const MINUTE = 60_000;
const RETRY_DELAYS = [5 * MINUTE, 30 * MINUTE, 3 * 60 * MINUTE, 12 * 60 * MINUTE];

// Kept outside the components: list rows are unmounted and mounted again while scrolling, and
// the same image can be shown several times. `retryAt: null` waits for a connection.
const failures = new Map<string, { count: number; retryAt: number | null }>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Only needed while an image waits for a connection.
let unsubscribeOnline: (() => void) | null = null;
function retryWhenOnline() {
  unsubscribeOnline ??= onlineManager.subscribe((online) => {
    if (!online) return;
    unsubscribeOnline?.();
    unsubscribeOnline = null;
    for (const failure of failures.values()) failure.retryAt ??= 0;
    notify();
  });
}

function isWaiting(key: string | undefined) {
  const failure = key ? failures.get(key) : undefined;
  if (!failure) return false;
  return failure.retryAt === null || Date.now() < failure.retryAt;
}

function markFailed(key: string) {
  // Several views of one image report the same failure.
  if (isWaiting(key)) return;
  const count = failures.get(key)?.count ?? 0;
  if (onlineManager.isOnline()) {
    const delay = RETRY_DELAYS[Math.min(count, RETRY_DELAYS.length - 1)];
    failures.set(key, { count: count + 1, retryAt: Date.now() + delay });
  } else {
    failures.set(key, { count, retryAt: null });
    retryWhenOnline();
  }
  notify();
}

/** Lets every failed image load again at once, e.g. after the user refreshed the list. */
export function resetFailedImages() {
  failures.clear();
  notify();
}

/**
 * Tells whether an image failed and should be replaced by a placeholder for now. Pass the
 * returned handlers to the image. `key` identifies the request: its URL, plus the access token
 * if the answer depends on it.
 */
export function useImageRetry(key: string | undefined) {
  const failed = useSyncExternalStore(subscribe, () => isWaiting(key), () => false);

  useEffect(() => {
    const retryAt = failed && key ? failures.get(key)?.retryAt : null;
    if (retryAt == null) return;
    const timer = setTimeout(notify, Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [failed, key]);

  const onError = useCallback(() => {
    if (key) markFailed(key);
  }, [key]);
  const onLoad = useCallback(() => {
    if (key) failures.delete(key);
  }, [key]);

  return { failed, onError, onLoad };
}
