import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useReducer, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { deleteStampings, type StampBooklet, type Stampbox, type VisitStamping } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { triggerHaptic } from '@/lib/haptics-preferences';
import type { OfflineVisit } from '@/lib/offline-visit-queue';
import { useOfflineVisits } from '@/lib/offline-visits';
import { queryKeys, useAuthorizedRequest } from '@/lib/queries';
import { formatVisitDay } from '@/lib/redate-visits';

/** How long a removal waits before it reaches the server; taking it back until then changes nothing there. */
export const REMOVAL_DELAY_MS = 5000;

/** After a lost connection, when it is unclear whether the server has deleted the visits. */
const REMOVAL_RETRY_MS = 15_000;

export type BookletVisit = VisitStamping & { pendingSync?: boolean };
export type RemovedVisit = {
  visit: BookletVisit;
  stamp: Stampbox;
  /** Set since the booklet was opened. */
  fresh: boolean;
  /** The server may not have it (any more), so undoing sends it again. */
  resend: boolean;
};

export const visitTime = (visit: VisitStamping) => visit.visitedAt || visit.createdAt;

/** The visit time for new stamps: now, or the same time of day on the chosen day. */
export function quickVisitTime(day: Date | null, now = new Date()) {
  const time = new Date(now);
  if (day) time.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
  return new Date(Math.min(time.getTime(), now.getTime())).toISOString();
}

/**
 * Sets and removes stamps of one booklet by tapping. Every change is visible at once. New visits
 * go through the queue of the offline visits, removals are collected and sent together.
 */
export function useQuickBookletStamps(booklet: StampBooklet | undefined, serverVisits: BookletVisit[] | undefined, notify: (message: string) => void) {
  // The state lives in refs that change between renders, which the React compiler must not cache.
  'use no memo';
  const { quick, entries, uploaded } = useOfflineVisits();
  const { canPerformWrites } = useAuth();
  const userId = useIdTokenClaims<{ sub?: string }>()?.sub;
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const [, render] = useReducer((count: number) => count + 1, 0);
  // Refs, because a second tap can arrive before the next render.
  const added = useRef(new Map<string, BookletVisit>()).current;
  const removed = useRef(new Map<string, RemovedVisit>()).current;
  const fresh = useRef(new Set<string>()).current;
  const restored = useRef(new Set<string>()).current;
  const deleting = useRef(new Set<string>()).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Deletions the server has not answered yet. */
  const running = useRef(0);
  // Everything that has to happen in order: taking back an upload, deleting, restoring.
  const work = useRef<Promise<unknown>>(Promise.resolve());

  const queued = useMemo(() => {
    const own = (entry: OfflineVisit) => booklet && (entry.bookletId ? entry.bookletId === booklet.ID : booklet.isPrimary);
    return { waiting: entries.filter(own), sent: (uploaded ?? []).filter(own) };
  }, [booklet, entries, uploaded]);

  function currentVisits(): BookletVisit[] | undefined {
    if (!serverVisits) return undefined;
    const visits = new Map(serverVisits.map((visit) => [visit.ID, visit]));
    for (const { id, stamp, visitedAt, status } of [...queued.sent, ...queued.waiting]) {
      if (status === 'failed') visits.delete(id);
      else if (!visits.has(id)) visits.set(id, { ID: id, stamp_ID: stamp.ID, visitedAt, pendingSync: true });
    }
    for (const visit of added.values()) {
      if (!visits.has(visit.ID) && !queued.waiting.some((entry) => entry.id === visit.ID)) visits.set(visit.ID, visit);
    }
    return [...visits.values()].filter((visit) => !removed.has(visit.ID));
  }

  // Once the queue or the server lists a visit, that is the state to show.
  useEffect(() => {
    if (!added.size) return;
    const known = new Set([...queued.waiting, ...queued.sent].map((entry) => entry.id).concat((serverVisits ?? []).map((visit) => visit.ID)));
    for (const id of added.keys()) if (known.has(id)) added.delete(id);
  }, [added, queued, serverVisits]);

  const rejected = queued.waiting.filter((entry) => entry.status === 'failed' && (fresh.has(entry.id) || restored.has(entry.id)));
  const reported = useRef(new Set<string>()).current;
  useEffect(() => {
    const news = rejected.filter((entry) => !reported.has(entry.id));
    if (!news.length) return;
    news.forEach((entry) => reported.add(entry.id));
    notify(news.length === 1 ? `${stampLabel(news[0].stamp)} konnte nicht gestempelt werden.` : `${news.length} Stempel konnten nicht gespeichert werden.`);
  });

  function inOrder(step: () => Promise<unknown>) {
    work.current = work.current.then(step).catch(() => undefined);
  }

  async function save(visit: BookletVisit, stamp: Stampbox) {
    if (!quick || !booklet) return false;
    try {
      await quick.record({ id: visit.ID, stamp, visitedAt: visitTime(visit) || new Date().toISOString() }, booklet);
      return true;
    } catch {
      added.delete(visit.ID);
      render();
      void triggerHaptic('error');
      notify(`${stampLabel(stamp)} konnte nicht gespeichert werden. Bitte erneut versuchen.`);
      return false;
    }
  }

  function add(stamp: Stampbox, day: Date | null) {
    const visit: BookletVisit = { ID: randomUUID(), stamp_ID: stamp.ID, visitedAt: quickVisitTime(day), pendingSync: true };
    fresh.add(visit.ID);
    added.set(visit.ID, visit);
    // A stamp rejected in this overview earlier makes room for the new one.
    const failed = queued.waiting.filter((entry) => entry.quick && entry.status === 'failed' && entry.stamp.ID === stamp.ID);
    void save(visit, stamp).then((stored) => {
      if (stored) for (const entry of failed) void quick?.withdraw(entry.id).catch(() => undefined);
    });
    render();
  }

  function remove(visit: BookletVisit, stamp: Stampbox) {
    const waiting = added.has(visit.ID) || queued.waiting.some((entry) => entry.id === visit.ID);
    if (!canPerformWrites && (!waiting || quick?.mayBeSent(visit.ID))) {
      notify('Zum Entfernen übertragener Stempel brauchst du eine Internetverbindung.');
      return;
    }
    added.delete(visit.ID);
    removed.set(visit.ID, { visit, stamp, fresh: fresh.has(visit.ID), resend: waiting });
    if (waiting) {
      inOrder(async () => {
        const unsent = await quick?.withdraw(visit.ID);
        if ((!unsent || restored.has(visit.ID)) && removed.has(visit.ID)) deleteLater(visit.ID);
      });
    } else deleteLater(visit.ID);
    render();
  }

  function deleteLater(id: string, delay = REMOVAL_DELAY_MS) {
    deleting.add(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current.sendRemovals(), delay);
  }

  function sendRemovals() {
    clearTimeout(timer.current);
    // Without a connection they wait for the next one.
    if (!deleting.size || !canPerformWrites) return;
    const ids = [...deleting];
    deleting.clear();
    for (const id of ids) {
      const item = removed.get(id);
      if (item) item.resend = true;
    }
    inOrder(async () => {
      let refused: string[];
      running.current += 1;
      try {
        refused = await authorizedRequest((token) => deleteStampings(token, ids));
      } catch {
        // Whether the server deleted them is unknown. Deleting again is harmless.
        for (const id of ids) if (removed.has(id)) deleteLater(id, REMOVAL_RETRY_MS);
        return;
      } finally {
        running.current -= 1;
      }
      const done = ids.filter((id) => !refused.includes(id));
      if (done.length) quick?.deleted(done);
      if (refused.length) {
        const back = refused.flatMap((id) => removed.get(id) ?? []);
        refused.forEach((id) => removed.delete(id));
        render();
        void triggerHaptic('error');
        if (back.length) notify(back.length === 1 ? `${stampLabel(back[0].stamp)} konnte nicht entfernt werden.` : `${back.length} Stempel konnten nicht entfernt werden.`);
        void queryClient.invalidateQueries({ queryKey: queryKeys.bookletVisits(userId, booklet?.ID) });
      }
    });
  }

  /** Brings a removed visit back with its own date. */
  function restore({ visit, stamp, resend }: RemovedVisit) {
    removed.delete(visit.ID);
    // Not deleted yet: the server still has it unchanged.
    if (!deleting.delete(visit.ID) || resend) {
      restored.add(visit.ID);
      added.set(visit.ID, visit);
      // With its old ID, so a visit that is still there after all is recognized and not doubled.
      inOrder(async () => { if (!removed.has(visit.ID)) await save(visit, stamp); });
    }
    render();
  }

  /** Without the delay for undoing. Stamps still being taken back become removals first. */
  function flushRemovals() {
    sendRemovals();
    return work.current.then(() => { sendRemovals(); return work.current; });
  }

  // Opening the booklet again at once must not show removed stamps until the data is reloaded.
  function leave() {
    if (removed.size) {
      queryClient.setQueryData<VisitStamping[]>(queryKeys.bookletVisits(userId, booklet?.ID),
        (visits) => visits?.filter((visit) => !removed.has(visit.ID)));
    }
    void flushRemovals().then(() => {
      clearTimeout(timer.current);
      // Removals that did not reach the server are given up: show what it really has.
      if (deleting.size) void queryClient.invalidateQueries({ queryKey: queryKeys.bookletVisits(userId, booklet?.ID) });
      quick?.finish();
    });
  }

  const latest = useRef({ sendRemovals, flushRemovals, leave });
  latest.current = { sendRemovals, flushRemovals, leave };
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'background') void latest.current.flushRemovals(); });
    return () => {
      subscription.remove();
      latest.current.leave();
    };
  }, []);

  // Reloading or closing the tab right after a removal would drop it.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window.addEventListener !== 'function') return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!deleting.size && !running.current) return;
      event.preventDefault();
      latest.current.sendRemovals();
    };
    window.addEventListener('beforeunload', warn);
    // Leaving the booklet sends the removals; the warning stays until they are through.
    return () => { void latest.current.flushRemovals().then(() => window.removeEventListener('beforeunload', warn)); };
  }, [deleting]);

  useEffect(() => { if (canPerformWrites) latest.current.sendRemovals(); }, [canPerformWrites]);

  const undoable = () => [...removed.values()].filter((item) => !item.fresh);
  return {
    visits: currentVisits(),
    /** Whether new stamps can be saved, on the phone also without a connection. */
    ready: Boolean(quick?.ready && booklet),
    /** Older visits that can still be brought back, the last removed one at the end. */
    undoable: undoable(),
    restore,
    /** Sets the stamp of a number, or removes its only visit. Several visits are never removed. */
    toggle(places: readonly Stampbox[], day: Date | null): 'done' | 'repeated' {
      const placeOf = (visit: BookletVisit) => places.find((place) => place.ID === visit.stamp_ID);
      const visits = currentVisits()?.filter(placeOf);
      if (!visits || !quick?.ready) return 'done';
      if (visits.length > 1) return 'repeated';
      if (visits.length) {
        remove(visits[0], placeOf(visits[0])!);
        return 'done';
      }
      // A stamp set here just now only makes way for a new one if another day was chosen meanwhile.
      const sameDay = (visit: BookletVisit) =>
        new Date(visitTime(visit) ?? 0).toDateString() === new Date(quickVisitTime(day)).toDateString();
      const previous = [...removed.values()].filter((item) => placeOf(item.visit) && (!item.fresh || sameDay(item.visit))).at(-1);
      if (previous) {
        restore(previous);
        if (previous.fresh) return 'done';
        const time = visitTime(previous.visit);
        notify(`${stampLabel(previous.stamp)} ist wieder da${time ? `, besucht am ${formatVisitDay(new Date(time))}` : ''}.`);
      } else add(places[0], day);
      return 'done';
    },
  };
}

export const stampLabel = (stamp: Stampbox) => /^\d+$/.test(stamp.number) && Number(stamp.number) <= 222 ? `Nr. ${Number(stamp.number)}` : `„${stamp.name}“`;
