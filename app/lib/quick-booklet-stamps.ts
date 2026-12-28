import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useReducer, useRef } from 'react';
import { AppState } from 'react-native';

import { deleteStampings, type StampBooklet, type Stampbox, type VisitStamping } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { triggerHaptic } from '@/lib/haptics-preferences';
import type { OfflineVisit } from '@/lib/offline-visit-queue';
import { useOfflineVisits } from '@/lib/offline-visits';
import { queryKeys, useAuthorizedRequest } from '@/lib/queries';
import { formatVisitDay } from '@/lib/redate-visits';

/** How long a removal waits before it reaches the server; taking it back until then changes nothing there. */
export const REMOVAL_DELAY_MS = 5000;

export type BookletVisit = VisitStamping & { pendingSync?: boolean };
export type RemovedVisit = {
  visit: BookletVisit;
  stamp: Stampbox;
  /** Set since the booklet was opened. */
  fresh: boolean;
  /** Was not uploaded yet, so the server alone cannot bring it back. */
  waiting: boolean;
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

  function save(visit: BookletVisit, stamp: Stampbox) {
    if (!quick || !booklet) return Promise.resolve();
    return quick.record({ id: visit.ID, stamp, visitedAt: visitTime(visit) || new Date().toISOString() }, booklet).catch(() => {
      added.delete(visit.ID);
      render();
      void triggerHaptic('error');
      notify(`${stampLabel(stamp)} konnte nicht gespeichert werden. Bitte erneut versuchen.`);
    });
  }

  function add(stamp: Stampbox, day: Date | null) {
    const visit: BookletVisit = { ID: randomUUID(), stamp_ID: stamp.ID, visitedAt: quickVisitTime(day), pendingSync: true };
    fresh.add(visit.ID);
    added.set(visit.ID, visit);
    // A visit the server rejected earlier makes room for the new one.
    for (const entry of queued.waiting) {
      if (entry.status === 'failed' && entry.stamp.ID === stamp.ID) void quick?.withdraw(entry.id).catch(() => undefined);
    }
    void save(visit, stamp);
    render();
  }

  function remove(visit: BookletVisit, stamp: Stampbox) {
    const waiting = added.has(visit.ID) || queued.waiting.some((entry) => entry.id === visit.ID);
    if (!waiting && !canPerformWrites) {
      notify('Zum Entfernen übertragener Stempel brauchst du eine Internetverbindung.');
      return;
    }
    added.delete(visit.ID);
    removed.set(visit.ID, { visit, stamp, fresh: fresh.has(visit.ID), waiting });
    if (waiting) {
      inOrder(async () => {
        const unsent = await quick?.withdraw(visit.ID);
        if ((!unsent || restored.has(visit.ID)) && removed.has(visit.ID)) deleteLater(visit.ID);
      });
    } else deleteLater(visit.ID);
    render();
  }

  function deleteLater(id: string) {
    deleting.add(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current.sendRemovals(), REMOVAL_DELAY_MS);
  }

  function sendRemovals() {
    clearTimeout(timer.current);
    if (!deleting.size) return;
    const ids = [...deleting];
    deleting.clear();
    inOrder(async () => {
      try {
        await authorizedRequest((token) => deleteStampings(token, ids));
        quick?.deleted(ids);
      } catch {
        const back = ids.flatMap((id) => removed.get(id) ?? []);
        ids.forEach((id) => removed.delete(id));
        render();
        void triggerHaptic('error');
        if (back.length) notify(back.length === 1 ? `${stampLabel(back[0].stamp)} konnte nicht entfernt werden.` : `${back.length} Stempel konnten nicht entfernt werden.`);
        // A lost answer may hide a finished removal.
        void queryClient.invalidateQueries({ queryKey: queryKeys.bookletVisits(userId, booklet?.ID) });
      }
    });
  }

  /** Brings a removed visit back with its own date. */
  function restore({ visit, stamp, waiting }: RemovedVisit) {
    removed.delete(visit.ID);
    // Not deleted yet: the server still has it unchanged.
    if (!deleting.delete(visit.ID) || waiting) {
      restored.add(visit.ID);
      added.set(visit.ID, visit);
      // With its old ID, so a visit that is still there after all is recognized and not doubled.
      inOrder(async () => { if (!removed.has(visit.ID)) await save(visit, stamp); });
    }
    render();
  }

  // Opening the booklet again at once must not show removed stamps until the data is reloaded.
  function leave() {
    sendRemovals();
    if (removed.size) {
      queryClient.setQueryData<VisitStamping[]>(queryKeys.bookletVisits(userId, booklet?.ID),
        (visits) => visits?.filter((visit) => !removed.has(visit.ID)));
    }
    void work.current.then(() => quick?.finish());
  }

  const latest = useRef({ sendRemovals, leave });
  latest.current = { sendRemovals, leave };
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'background') latest.current.sendRemovals(); });
    return () => {
      subscription.remove();
      latest.current.leave();
    };
  }, []);

  const undoable = () => [...removed.values()].filter((item) => !item.fresh);
  return {
    visits: currentVisits(),
    /** Whether new stamps can be saved, on the phone also without a connection. */
    ready: Boolean(quick?.ready && booklet),
    /** Older visits that can still be brought back, the last removed one at the end. */
    undoable: undoable(),
    restore,
    /** Sets the stamp, or removes its only visit. Several visits are never removed. */
    toggle(stamp: Stampbox, sameNumber: readonly string[], day: Date | null): 'done' | 'repeated' {
      const visits = currentVisits()?.filter((visit) => sameNumber.includes(visit.stamp_ID ?? ''));
      if (!visits || !quick?.ready) return 'done';
      if (visits.length > 1) return 'repeated';
      if (visits.length) {
        remove(visits[0], stamp);
        return 'done';
      }
      const previous = undoable().filter((item) => sameNumber.includes(item.visit.stamp_ID ?? '')).at(-1);
      if (previous) {
        restore(previous);
        const time = visitTime(previous.visit);
        notify(`${stampLabel(stamp)} ist wieder da${time ? `, besucht am ${formatVisitDay(new Date(time))}` : ''}.`);
      } else add(stamp, day);
      return 'done';
    },
  };
}

export const stampLabel = (stamp: Stampbox) => /^\d+$/.test(stamp.number) && Number(stamp.number) <= 222 ? `Nr. ${Number(stamp.number)}` : `„${stamp.name}“`;
