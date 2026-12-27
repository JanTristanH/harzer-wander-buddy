import { publishStampingSuccess } from '@/lib/stamping-feedback';
import { privateStorage } from '@/lib/private-storage';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { HttpStatusError, syncOfflineStamping, type StampBooklet, type Stampbox } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { useConnectivity } from '@/lib/connectivity';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { OfflineVisitQueue, type OfflineVisit } from '@/lib/offline-visit-queue';
import { OfflineVisitsContext } from '@/lib/offline-visits';
import { queryKeys } from '@/lib/queries';
import { invalidateVisitQueries, markVisitQueriesStale } from '@/lib/query-invalidation';

type Confirmation = OfflineVisit & { staleStamp?: Stampbox };

function cachedStamp(data: unknown, id: string) {
  return (data as { stamps?: Stampbox[] } | undefined)?.stamps?.find((stamp) => stamp.ID === id);
}

const STORE_ERROR = 'Besuche konnten nicht sicher auf diesem Gerät gespeichert werden. Bitte erneut versuchen.';

export function NativeOfflineVisitsProvider({ children }: React.PropsWithChildren) {
  const auth = useAuth();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const { isOnline } = useConnectivity();
  const queryClient = useQueryClient();
  const userId = auth.isAuthenticated ? claims?.sub : undefined;
  const nativeUserId = Platform.OS === 'web' ? undefined : userId;
  const activeQueue = useRef<OfflineVisitQueue | null>(null);
  const [queue, setQueue] = useState<OfflineVisitQueue | null>(null);
  const [snapshot, setSnapshot] = useState<{ entries: readonly OfflineVisit[]; syncing: boolean }>({ entries: [], syncing: false });
  const [confirmedByQuery, setConfirmedByQuery] = useState(new Map<string, readonly Confirmation[]>());
  const [uploaded, setUploaded] = useState<readonly OfflineVisit[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const live = useRef({ auth, isOnline, userId: nativeUserId });
  live.current = { auth, isOnline, userId: nativeUserId };
  const queueOwner = queue?.userId;

  useEffect(() => {
    setConfirmedByQuery(new Map());
    if (!nativeUserId) return;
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
  }, [nativeUserId, queryClient]);

  useEffect(() => {
    setReady(false);
    setStorageError(null);
    setSnapshot({ entries: [], syncing: false });
    setUploaded([]);
    if (!nativeUserId) { setQueue(null); return; }
    const next = new OfflineVisitQueue(privateStorage,
      `hwb-offline-visits-v1:${encodeURIComponent(appConfig.backendUrl)}:${encodeURIComponent(nativeUserId)}`, nativeUserId);
    setQueue(next);
    activeQueue.current = next;
    let active = true;
    const unsubscribe = next.subscribe(() => {
      if (active) setSnapshot({ entries: next.entries, syncing: next.syncing });
    });
    void next.load().then(() => { if (active) setReady(true); }).catch(() => {
      if (active) setStorageError(STORE_ERROR);
    });
    return () => { active = false; activeQueue.current = null; unsubscribe(); };
  }, [nativeUserId]);

  const flush = useCallback(async () => {
    if (!queue || !ready || queue.syncing || !queue.entries.some((entry) => entry.status === 'pending') || queue.userId !== nativeUserId || !nativeUserId) return;
    const owner = nativeUserId;
    // Returning to the same account creates a new queue with the same storage key.
    const isCurrent = () => activeQueue.current === queue && live.current.userId === owner;
    const sent: OfflineVisit[] = [];
    let rejected = false;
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
        sent.push(entry);
        setUploaded((previous) => [...previous.filter((item) => item.id !== entry.id), entry]);
        return true;
      }, () => live.current.isOnline && isCurrent() && AppState.currentState !== 'background',
      (error) => {
        const permanent = isCurrent() && error instanceof HttpStatusError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
        rejected ||= permanent;
        return permanent;
      });
    } catch {
      if (isCurrent()) setStorageError(STORE_ERROR);
    }
    if (rejected && isCurrent()) void triggerHaptic('error');
    if (!sent.length || !isCurrent()) return;
    const counted = sent.filter((entry) => !entry.otherBooklet);
    if (counted.length) publishStampingSuccess({ owner, visitIds: counted.map((entry) => entry.id) });
    await invalidateVisitQueries(queryClient);
    if (!isCurrent()) return;
    // A failed or skipped refetch leaves the old snapshot invalidated. Keep
    // only its display override, never a second upload or synthetic cache data.
    const stale = queryClient.getQueryCache().findAll({ predicate: (query) =>
      query.queryKey[1] === owner && query.state.isInvalidated && query.state.data !== undefined &&
      ['stamps-overview', 'stamps-overview-by-filter', 'map-data'].includes(String(query.queryKey[0])),
    });
    const sentIds = new Set(sent.map((entry) => entry.id));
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
    setUploaded((previous) => previous.filter((item) => !sentIds.has(item.id)));
  }, [nativeUserId, queryClient, queue, ready]);

  useEffect(() => {
    if (!isOnline || !ready) return;
    void flush();
    const interval = setInterval(() => { void flush(); }, 30_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void flush(); });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [flush, isOnline, ready, snapshot.entries]);

  const record = useCallback(async (stamp: Stampbox, otherBookletId?: string) => {
    if (!queue || !ready || !nativeUserId || queue.userId !== nativeUserId || storageError) {
      throw new Error(storageError || 'Lokaler Besuchsspeicher ist noch nicht bereit.');
    }
    if (activeQueue.current !== queue) throw new Error('Der Besuchsspeicher ist nicht mehr aktiv.');
    // Capture once, before persistence; retries retain the actual visit time.
    // The booklet is fixed now as well: another primary booklet later must not move the visit.
    const bookletId = otherBookletId ??
      queryClient.getQueryData<StampBooklet[]>(queryKeys.stampBooklets(nativeUserId))?.find((booklet) => booklet.isPrimary)?.ID;
    const entry: OfflineVisit = { id: randomUUID(), stamp, visitedAt: new Date().toISOString(), status: 'pending',
      ...(bookletId ? { bookletId } : {}), ...(otherBookletId ? { otherBooklet: true } : {}) };
    try { await queue.add(entry); }
    catch { if (activeQueue.current === queue) setStorageError(STORE_ERROR); throw new Error(STORE_ERROR); }
    return entry.id;
  }, [nativeUserId, queryClient, queue, ready, storageError]);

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

  // An acknowledgement that could not be stored leaves the visit in the queue as well.
  const reloading = useMemo(() => uploaded.filter((visit) => !snapshot.entries.some((entry) => entry.id === visit.id)),
    [uploaded, snapshot.entries]);
  const ownsSnapshot = queueOwner === nativeUserId && Boolean(nativeUserId);
  return <OfflineVisitsContext.Provider value={{
    isNative: Platform.OS !== 'web',
    canRecord: ownsSnapshot && ready && !storageError,
    userId: nativeUserId,
    entries: ownsSnapshot ? snapshot.entries : [],
    uploaded: ownsSnapshot ? reloading : undefined,
    confirmedByQuery: ownsSnapshot ? confirmedByQuery : undefined,
    syncing: ownsSnapshot && snapshot.syncing,
    storageError: ownsSnapshot ? storageError : null,
    record, retry, discard, clearConfirmation,
  }}>{children}</OfflineVisitsContext.Provider>;
}
