import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import type { Stampbox } from './api';
import { useDogVisits } from './dog-visits';
import { parseStampedUserIds } from './stamped-user-ids';
import { isSpecialStamp } from './stamp-catalog';

export const DOG_ID = 'local:dog';
export const DOG_LEVELS = [
  [15, 'Bronze'], [50, 'Silber'], [100, 'Gold'],
  [150, 'Vier-Pfoten-König'], [222, 'Vier-Pfoten-Kaiser'],
] as const;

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
  const visits = useDogVisits(owner);
  const [profile, setProfile] = useState<{ owner: string; name: string }>();
  const [selectedOwner, setSelectedOwner] = useState<string>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    setSelectedOwner(undefined);
    setProfile(undefined);
    setLoadError(false);
    if (!owner) return;
    let active = true;
    AsyncStorage.getItem('@hwb:dog-name:' + owner).then(name => {
      if (active) setProfile({ owner, name: name ?? '' });
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [owner]);

  if (!owner) return;
  const name = profile?.owner === owner ? profile.name : undefined;
  return {
    owner, name, visits, loadError,
    selected: !!name && selectedOwner === owner,
    select: (value: boolean) => setSelectedOwner(value ? owner : undefined),
    save: async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed || name === undefined) return;
      await AsyncStorage.setItem('@hwb:dog-name:' + owner, trimmed);
      setProfile({ owner, name: trimmed });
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
