import { onlineManager } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

// A failed image is asked for again only after these pauses; the last one repeats.
const MINUTE = 60_000;
const RETRY_DELAYS = [5 * MINUTE, 30 * MINUTE, 3 * 60 * MINUTE, 12 * 60 * MINUTE];

// Kept outside the components: list rows are unmounted and mounted again while scrolling, and
// the same image can be shown several times. `retryAt: null` waits for a connection.
const failures = new Map<string, { count: number; retryAt: number | null; access: number }>();
const listeners = new Set<() => void>();

// Marks which login a request was made with, without keeping the token itself in memory.
function fingerprint(token: string) {
  let hash = 0;
  for (let i = 0; i < token.length; i++) hash = (Math.imul(hash, 31) + token.charCodeAt(i)) | 0;
  return hash;
}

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

function isWaiting(uri: string | undefined, access: number) {
  const failure = uri ? failures.get(uri) : undefined;
  if (!failure || failure.access !== access) return false;
  return failure.retryAt === null || Date.now() < failure.retryAt;
}

function markFailed(uri: string, access: number) {
  // Several views of one image report the same failure.
  if (isWaiting(uri, access)) return;
  const count = failures.get(uri)?.count ?? 0;
  if (onlineManager.isOnline()) {
    const delay = RETRY_DELAYS[Math.min(count, RETRY_DELAYS.length - 1)];
    failures.set(uri, { count: count + 1, retryAt: Date.now() + delay, access });
  } else {
    failures.set(uri, { count, retryAt: null, access });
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
 * returned handlers to the image. If the answer depends on the login, pass the token too: a
 * renewed token or another account asks again at once.
 */
export function useImageRetry(uri: string | undefined, token?: string | null) {
  const access = fingerprint(token ?? '');
  const failed = useSyncExternalStore(subscribe, () => isWaiting(uri, access), () => false);

  useEffect(() => {
    const retryAt = failed && uri ? failures.get(uri)?.retryAt : null;
    if (retryAt == null) return;
    // A little later, so a timer that fires early does not find the pause still running.
    const timer = setTimeout(notify, Math.max(0, retryAt - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [failed, uri]);

  const onError = useCallback(() => {
    if (uri) markFailed(uri, access);
  }, [access, uri]);
  const onLoad = useCallback(() => {
    if (uri && failures.delete(uri)) notify();
  }, [uri]);

  return { failed, onError, onLoad };
}
