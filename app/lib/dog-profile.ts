import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { sendDogChanges, type Stampbox } from './api';
import { changeDogPass, registerDogCache, syncDogPass, useDogSnapshot } from './dog-visits';
import { parseStampedUserIds } from './stamped-user-ids';
import { isSpecialStamp } from './stamp-catalog';

export const DOG_ID = 'local:dog';
export const DOG_LEVELS = [
  [15, 'Bronze', 'bronze'], [50, 'Silber', 'silver'], [100, 'Gold', 'gold'],
  [150, 'Vier-Pfoten-König', 'king'], [222, 'Vier-Pfoten-Kaiser', 'emperor'],
] as const;

export function earnedDogBadges(count: number) {
  return DOG_LEVELS.filter(([goal]) => count >= goal);
}

export function dogPassEntries(stamps: Stampbox[], visits: ReadonlySet<string>) {
  const entries = new Map<number, Stampbox>();
  for (const stamp of stamps) {
    if (isSpecialStamp(stamp)) continue;
    const number = Number(stamp.number);
    if (!entries.has(number) || visits.has(stamp.ID)) entries.set(number, stamp);
  }
  return [...entries.values()].sort((a, b) => Number(a.number) - Number(b.number));
}

export function useDogProfile(owner?: string, token?: string | null) {
  const snapshot = useDogSnapshot(owner);
  const pass = snapshot?.pass;
  const history = pass && pass.history;
  const visits = history && new Set(history.map(entry => entry.stampId));
  const [selectedOwner, setSelectedOwner] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<string>();
  const [sharing, setSharing] = useState(false);
  const refresh = useCallback(async () => {
    if (!owner || !token) return;
    try {
      await syncDogPass(owner, changes => sendDogChanges(token, owner, changes));
      setFailed(false);
    } catch { setFailed(true); }
    finally { setLoaded(owner); }
  }, [owner, token]);

  useEffect(() => {
    setSelectedOwner(undefined);
    setLoaded(undefined);
    setFailed(false);
    if (owner) registerDogCache(owner);
  }, [owner]);
  useEffect(() => {
    if (!owner || !token) return;
    void refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => sub.remove();
  }, [owner, token, refresh]);
  useEffect(() => {
    if (!token || !snapshot?.pending) return;
    if (failed) {
      const retry = setInterval(refresh, 30000);
      return () => clearInterval(retry);
    }
    const timer = setTimeout(refresh, 100);
    return () => clearTimeout(timer);
  }, [snapshot, token, failed, refresh]);

  if (!owner) return;
  const name = token && loaded !== owner && !pass?.name ? undefined : pass?.name;
  return {
    owner, name, visits, history, loadError: pass === null,
    picture: pass?.picture, frame: pass?.frame, shared: pass?.shared ?? false,
    online: !!token, sharing, failed, pending: !!snapshot?.pending, refresh,
    setShared: async (shared: boolean) => {
      if (!token || sharing) return;
      setSharing(true);
      try {
        await syncDogPass(owner, changes => sendDogChanges(token, owner, changes), shared);
        setFailed(false);
      } finally { setSharing(false); }
    },
    selected: !!name && selectedOwner === owner,
    select: (value: boolean) => setSelectedOwner(value ? owner : undefined),
    save: async (value: string, picture?: string, frame?: string) => {
      const trimmed = value.trim();
      if (!trimmed || name === undefined) return;
      await changeDogPass(owner, { type: 'profile', name: trimmed, picture, frame });
    },
  };
}

export type DogProfile = NonNullable<ReturnType<typeof useDogProfile>>;

// Only enrich presentation data. The dog never enters server user lists or query caches.
export function withDogStatus<T extends Stampbox>(stamp: T, dog: Pick<DogProfile, 'selected' | 'visits'> | undefined, people: number) {
  if (!dog?.selected) return stamp;
  const visited = dog.visits?.has(stamp.ID) ?? false;
  const ids = [...parseStampedUserIds(stamp.stampedUserIds)];
  return {
    ...stamp,
    stampedUserIds: visited ? [...ids, DOG_ID] : ids,
    groupSize: people + 1,
    totalGroupStampings: (people === 1 ? Number(!!stamp.hasVisited) : stamp.totalGroupStampings ?? ids.length) + Number(visited),
  };
}
