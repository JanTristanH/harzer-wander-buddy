import { publishStampingSuccess } from '@/lib/stamping-feedback';
import { privateStorage } from '@/lib/private-storage';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { createStampings, HttpStatusError, syncOfflineStamping, type StampBooklet, type Stampbox, type VisitStamping } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { useConnectivity } from '@/lib/connectivity';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { OfflineVisitQueue, type BundleResult, type OfflineVisit } from '@/lib/offline-visit-queue';
import { OfflineVisitsContext, type QuickVisits } from '@/lib/offline-visits';
import { queryKeys } from '@/lib/queries';
import { invalidateVisitQueries, markVisitQueriesStale } from '@/lib/query-invalidation';

type Confirmation = OfflineVisit & { staleStamp?: Stampbox };

function cachedStamp(data: unknown, id: string) {
  return (data as { stamps?: Stampbox[] } | undefined)?.stamps?.find((stamp) => stamp.ID === id);
}

// Taps in the number overview follow each other quickly: one upload per pause instead of one per
// tap, and the visit data reloads only once the user stops.
const QUICK_UPLOAD_DELAY_MS = 1200;
const QUICK_RELOAD_DELAY_MS = 3000;
const BUNDLE_TIMEOUT_MS = 30_000;
/** The server reports new badges for at most this many visits at once. */
const MAX_FEEDBACK_VISITS = 250;

const STORE_ERROR = 'Besuche konnten nicht sicher auf diesem Gerät gespeichert werden. Bitte erneut versuchen.';

export function NativeOfflineVisitsProvider({ children }: React.PropsWithChildren) {
  const auth = useAuth();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const { isOnline } = useConnectivity();
  const queryClient = useQueryClient();
  const userId = auth.isAuthenticated ? claims?.sub : undefined;
  // The web uses the queue only for the number overview; it lives in the session storage there.
  const isWeb = Platform.OS === 'web';
  const activeQueue = useRef<OfflineVisitQueue | null>(null);
  const [queue, setQueue] = useState<OfflineVisitQueue | null>(null);
  const [snapshot, setSnapshot] = useState<{ entries: readonly OfflineVisit[]; syncing: boolean }>({ entries: [], syncing: false });
  const [confirmedByQuery, setConfirmedByQuery] = useState(new Map<string, readonly Confirmation[]>());
  const [uploaded, setUploaded] = useState<readonly OfflineVisit[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const live = useRef({ auth, isOnline, userId });
  live.current = { auth, isOnline, userId };
  // Uploaded from the number overview, but not reloaded yet.
  const quickSent = useRef<OfflineVisit[]>([]);
  const quickReported = useRef(new Set<string>());
  const quickOpen = useRef(false);
  const deletedIds = useRef(new Set<string>());
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopReload = useCallback(() => { clearTimeout(reloadTimer.current); reloadTimer.current = undefined; }, []);
  const queueOwner = queue?.userId;

  useEffect(() => {
    setConfirmedByQuery(new Map());
    if (!userId) return;
    return queryClient.getQueryCache().subscribe((event) => {
      const success = event.type === 'updated' && event.action.type === 'success' ? event.action : undefined;
      if (event.type !== 'removed' && !success) return;
      const { queryHash } = event.query;
      // Manual writes (including rollbacks) can target a different stamp.
      // A real fetch supersedes every confirmation even if the data is identical.
      setConfirmedByQuery((previous) => {
        const entries = previous.get(queryHash);
        if (!entries) return previous;
        const remaining = success?.manual
          ? entries.filter((entry) => cachedStamp(success.data, entry.stamp.ID) === entry.staleStamp)
          : [];
        if (remaining.length === entries.length) return previous;
        const next = new Map(previous);
        if (remaining.length) next.set(queryHash, remaining);
        else next.delete(queryHash);
        return next;
      });
    });
  }, [userId, queryClient]);

  useEffect(() => {
    setReady(false);
    setStorageError(null);
    setSnapshot({ entries: [], syncing: false });
    setUploaded([]);
    quickSent.current = [];
    quickReported.current.clear();
    quickOpen.current = false;
    if (!userId) { setQueue(null); return; }
    const next = new OfflineVisitQueue(privateStorage,
      `hwb-offline-visits-v1:${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(userId)}`, userId);
    setQueue(next);
    activeQueue.current = next;
    let active = true;
    const unsubscribe = next.subscribe(() => {
      if (active) setSnapshot({ entries: next.entries, syncing: next.syncing });
    });
    void next.load().then(() => { if (active) setReady(true); }).catch(() => {
      if (active) setStorageError(STORE_ERROR);
    });
    return () => { active = false; activeQueue.current = null; unsubscribe(); stopReload(); };
  }, [stopReload, userId]);

  // One message for everything saved in the number overview, once it was left.
  const reportQuick = useCallback(() => {
    if (!userId || quickOpen.current || !quickReported.current.size) return;
    publishStampingSuccess({ owner: userId, visitIds: [...quickReported.current].slice(-MAX_FEEDBACK_VISITS), badgesOnly: true });
    quickReported.current.clear();
  }, [userId]);

  // Reloads the visit data after uploads. Until then the overlay keeps showing the sent visits.
  const reload = useCallback(async (sent: readonly OfflineVisit[]) => {
    const isCurrent = () => activeQueue.current === queue && live.current.userId === userId;
    stopReload();
    sent = [...quickSent.current, ...sent];
    quickSent.current = [];
    reportQuick();
    await invalidateVisitQueries(queryClient);
    if (!isCurrent()) return;
    // A failed or skipped refetch leaves the old snapshot invalidated. Keep
    // only its display override, never a second upload or synthetic cache data.
    const stale = queryClient.getQueryCache().findAll({ predicate: (query) =>
      query.queryKey[1] === userId && query.state.isInvalidated && query.state.data !== undefined &&
      ['stamps-overview', 'stamps-overview-by-filter', 'map-data'].includes(String(query.queryKey[0])),
    });
    const sentIds = new Set(sent.map((entry) => entry.id));
    const counted = sent.filter((entry) => !entry.otherBooklet && !deletedIds.current.has(entry.id));
    const snapshots = stale.map(({ queryHash, state }) => ({
      queryHash, confirmations: counted.map((entry) => ({ ...entry, staleStamp: cachedStamp(state.data, entry.stamp.ID) })),
    }));
    if (counted.length && snapshots.length) setConfirmedByQuery((previous) => {
      const next = new Map(previous);
      for (const { queryHash, confirmations } of snapshots) {
        const others = (next.get(queryHash) ?? []).filter((item) => !sentIds.has(item.id));
        next.set(queryHash, [...others, ...confirmations]);
      }
      return next;
    });
    // The same for the visits of a booklet: a saved stamp that looks open would be set a second time.
    for (const bookletId of new Set(sent.map((entry) => entry.bookletId))) {
      const queryKey = queryKeys.bookletVisits(userId, bookletId);
      if (!queryClient.getQueryState(queryKey)?.isInvalidated) continue;
      queryClient.setQueryData<VisitStamping[]>(queryKey, (visits) => visits && [...visits, ...sent
        .filter((entry) => entry.bookletId === bookletId && !deletedIds.current.has(entry.id) && !visits.some((visit) => visit.ID === entry.id))
        .map((entry) => ({ ID: entry.id, stamp_ID: entry.stamp.ID, visitedAt: entry.visitedAt }))]);
      void queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
    }
    setUploaded((previous) => previous.filter((item) => !sentIds.has(item.id)));
  }, [queryClient, queue, reportQuick, stopReload, userId]);

  const reloadSoon = useCallback(() => {
    stopReload();
    reloadTimer.current = setTimeout(() => { void reload([]); }, QUICK_RELOAD_DELAY_MS);
  }, [reload, stopReload]);

  const flush = useCallback(async () => {
    if (!queue || !ready || queue.syncing || !queue.entries.some((entry) => entry.status === 'pending') || queue.userId !== userId || !userId) return;
    const owner = userId;
    // Returning to the same account creates a new queue with the same storage key.
    const isCurrent = () => activeQueue.current === queue && live.current.userId === owner;
    const sent: OfflineVisit[] = [];
    let rejected = false;
    const acknowledge = (entries: readonly OfflineVisit[]) => {
      const ids = new Set(entries.map((entry) => entry.id));
      for (const entry of entries) {
        if (!entry.quick) { sent.push(entry); continue; }
        quickSent.current.push(entry);
        quickReported.current.add(entry.id);
      }
      setUploaded((previous) => [...previous.filter((item) => !ids.has(item.id)), ...entries]);
    };
    try {
      await queue.flush(async (entry) => {
        if (!isCurrent()) return false;
        const token = await live.current.auth.getValidAccessToken();
        if (!token || !isCurrent() || !live.current.isOnline) return false;
        await syncOfflineStamping(token, owner, entry);
        if (!isCurrent()) return false;
        // Upload everything before reloading: a short window of signal must be enough
        // to save all visits. Until then the overlay keeps showing the sent ones.
        await markVisitQueriesStale(queryClient);
        if (!isCurrent()) return false;
        acknowledge([entry]);
        return true;
      }, () => live.current.isOnline && isCurrent() && (isWeb || AppState.currentState !== 'background'),
      (error) => {
        const permanent = isCurrent() && error instanceof HttpStatusError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
        rejected ||= permanent;
        return permanent;
      }, async (entries): Promise<BundleResult> => {
        const token = isCurrent() ? await live.current.auth.getValidAccessToken().catch(() => null) : null;
        if (!token || !isCurrent() || !live.current.isOnline) return 'stopped';
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), BUNDLE_TIMEOUT_MS);
        try {
          await createStampings(token, entries.map((entry) => (
            { id: entry.id, stampId: entry.stamp.ID, bookletId: entry.bookletId, visitedAt: entry.visitedAt })), controller.signal);
        } catch (error) {
          // Also after a lost answer: the single upload recognizes visits that were saved.
          return error instanceof HttpStatusError ? 'split' : 'stopped';
        } finally { clearTimeout(timeout); }
        await markVisitQueriesStale(queryClient);
        if (!isCurrent()) return 'stopped';
        acknowledge(entries);
        return 'sent';
      });
    } catch {
      if (isCurrent()) setStorageError(STORE_ERROR);
    }
    if (rejected && isCurrent()) void triggerHaptic('error');
    if (!isCurrent()) return;
    if (!sent.length) {
      if (quickSent.current.length) reloadSoon();
      return;
    }
    const counted = sent.filter((entry) => !entry.otherBooklet);
    if (counted.length) publishStampingSuccess({ owner, visitIds: counted.map((entry) => entry.id) });
    await reload(sent);
  }, [isWeb, queryClient, queue, ready, reload, reloadSoon, userId]);

  useEffect(() => {
    if (!isOnline || !ready) return;
    const pending = snapshot.entries.filter((entry) => entry.status === 'pending');
    // Every further tap restarts the delay. An upload that is already running takes it along.
    const delay = pending.length && pending.every((entry) => entry.quick)
      ? setTimeout(() => { void flush(); }, QUICK_UPLOAD_DELAY_MS) : undefined;
    if (!delay) void flush();
    const interval = setInterval(() => { void flush(); }, 30_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active' || isWeb) void flush(); });
    return () => { clearTimeout(delay); clearInterval(interval); subscription.remove(); };
  }, [flush, isOnline, isWeb, ready, snapshot.entries]);

  // Closing the tab also clears the session storage.
  const unsaved = isWeb && snapshot.entries.length > 0;
  useEffect(() => {
    if (!unsaved || typeof window.addEventListener !== 'function') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const record = useCallback(async (stamp: Stampbox, otherBookletId?: string) => {
    if (isWeb || !queue || !ready || !userId || queue.userId !== userId || storageError) {
      throw new Error(storageError || 'Lokaler Besuchsspeicher ist noch nicht bereit.');
    }
    if (activeQueue.current !== queue) throw new Error('Der Besuchsspeicher ist nicht mehr aktiv.');
    // Capture once, before persistence; retries retain the actual visit time.
    // The booklet is fixed now as well: another primary booklet later must not move the visit.
    const bookletId = otherBookletId ??
      queryClient.getQueryData<StampBooklet[]>(queryKeys.stampBooklets(userId))?.find((booklet) => booklet.isPrimary)?.ID;
    const entry: OfflineVisit = { id: randomUUID(), stamp, visitedAt: new Date().toISOString(), status: 'pending',
      ...(bookletId ? { bookletId } : {}), ...(otherBookletId ? { otherBooklet: true } : {}) };
    try { await queue.add(entry); }
    catch { if (activeQueue.current === queue) setStorageError(STORE_ERROR); throw new Error(STORE_ERROR); }
    return entry.id;
  }, [isWeb, userId, queryClient, queue, ready, storageError]);

  const retry = useCallback(async () => {
    if (!queue || activeQueue.current !== queue) return;
    try {
      if (!ready) {
        await queue.load();
        if (activeQueue.current !== queue) return;
        setReady(true);
      }
      await queue.retry();
      if (activeQueue.current !== queue) return;
      setStorageError(null);
      void flush();
    } catch { if (activeQueue.current === queue) setStorageError(STORE_ERROR); }
  }, [flush, queue, ready]);

  const discard = useCallback(async (id: string) => {
    if (!queue || activeQueue.current !== queue || queue.syncing) return;
    try { await queue.discard(id); await invalidateVisitQueries(queryClient); }
    catch { if (activeQueue.current === queue) setStorageError(STORE_ERROR); }
  }, [queryClient, queue]);

  // Deleting the last visit can leave an already-open cache structurally unchanged.
  const clearConfirmation = (visitId: string) => {
    if (!queue || activeQueue.current !== queue) return;
    setUploaded((previous) => previous.filter((entry) => entry.id !== visitId));
    setConfirmedByQuery((previous) => {
      const next = new Map(previous);
      for (const [hash, entries] of previous) {
        const remaining = entries.filter((entry) => entry.id !== visitId);
        if (remaining.length) next.set(hash, remaining);
        else next.delete(hash);
      }
      return next;
    });
  };

  const store = async <T,>(work: (current: OfflineVisitQueue) => Promise<T>) => {
    if (!queue || !ready || activeQueue.current !== queue) throw new Error('Der Besuchsspeicher ist nicht bereit.');
    try { return await work(queue); }
    catch { if (activeQueue.current === queue) setStorageError(STORE_ERROR); throw new Error(STORE_ERROR); }
  };
  const quick: QuickVisits = {
    ready: ready && !storageError && queueOwner === userId && Boolean(userId),
    async record({ id, stamp, visitedAt }, booklet) {
      quickOpen.current = true;
      deletedIds.current.delete(id);
      // Reloading waits as long as the user keeps tapping.
      if (reloadTimer.current) reloadSoon();
      await store((current) => current.add({ id, stamp, visitedAt, bookletId: booklet.ID, quick: true, status: 'pending',
        ...(booklet.isPrimary ? {} : { otherBooklet: true }) }));
    },
    mayBeSent: (id) => Boolean(queue?.mayBeSent(id)),
    withdraw: (id) => store((current) => current.withdraw(id)),
    restore: (entry) => store((current) => current.add(entry)),
    deleted(ids) {
      for (const id of ids) {
        deletedIds.current.add(id);
        quickReported.current.delete(id);
        clearConfirmation(id);
      }
      quickSent.current = quickSent.current.filter((entry) => !deletedIds.current.has(entry.id));
      void markVisitQueriesStale(queryClient);
      reloadSoon();
    },
    finish() {
      quickOpen.current = false;
      void flush().then(() => {
        if (activeQueue.current !== queue) return;
        if (reloadTimer.current || quickSent.current.length) void reload([]);
        else reportQuick();
      });
    },
  };

  // An acknowledgement that could not be stored leaves the visit in the queue as well.
  const reloading = useMemo(() => uploaded.filter((visit) => !snapshot.entries.some((entry) => entry.id === visit.id)),
    [uploaded, snapshot.entries]);
  const ownsSnapshot = queueOwner === userId && Boolean(userId);
  return <OfflineVisitsContext.Provider value={{
    isNative: !isWeb,
    canRecord: !isWeb && ownsSnapshot && ready && !storageError,
    userId,
    entries: ownsSnapshot ? snapshot.entries : [],
    uploaded: ownsSnapshot ? reloading : undefined,
    confirmedByQuery: ownsSnapshot ? confirmedByQuery : undefined,
    syncing: ownsSnapshot && snapshot.syncing,
    storageError: ownsSnapshot ? storageError : null,
    record, retry, discard, clearConfirmation, quick,
  }}>{children}</OfflineVisitsContext.Provider>;
}
