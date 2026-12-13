import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import type { Stampbox } from './api';
import { useDogHistory } from './dog-visits';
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

export function useDogProfile(owner?: string) {
  const history = useDogHistory(owner);
  const visits = history && new Set(history.map(entry => entry.stampId));
  const [profile, setProfile] = useState<{ owner: string; name: string; picture?: string; frame?: string }>();
  const [selectedOwner, setSelectedOwner] = useState<string>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    setSelectedOwner(undefined);
    setProfile(undefined);
    setLoadError(false);
    if (!owner) return;
    let active = true;
    AsyncStorage.getItem('@hwb:dog-profile:' + owner).then(async raw => {
      const data = raw ? JSON.parse(raw) : { name: await AsyncStorage.getItem('@hwb:dog-name:' + owner) ?? '' };
      if (typeof data.name !== 'string') throw new Error('Ungültiges Profil');
      if (active) setProfile({ owner, name: data.name, picture: data.picture, frame: data.frame });
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [owner]);

  if (!owner) return;
  const name = profile?.owner === owner ? profile.name : undefined;
  return {
    owner, name, visits, history, loadError,
    picture: profile?.owner === owner ? profile.picture : undefined,
    frame: profile?.owner === owner ? profile.frame : undefined,
    selected: !!name && selectedOwner === owner,
    select: (value: boolean) => setSelectedOwner(value ? owner : undefined),
    save: async (value: string, picture?: string, frame?: string) => {
      const trimmed = value.trim();
      if (!trimmed || name === undefined) return;
      const data = { name: trimmed, picture, frame };
      await AsyncStorage.setItem('@hwb:dog-profile:' + owner, JSON.stringify(data));
      setProfile({ owner, ...data });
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
