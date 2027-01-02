import React, { createContext, useContext, useMemo } from 'react';

import type { Stampbox } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFilteredStampsOverviewQuery, useGuestFilteredStampsOverviewQuery } from '@/lib/queries';
import { isSpecialStamp } from '@/lib/stamp-catalog';

export type StampLookup = {
  /** False while the stamps load or when they cannot be loaded. */
  ready: boolean;
  regular: (number: unknown) => Stampbox | undefined;
  /** The service names special stamps by the first eight characters of their ID. */
  special: (key: unknown) => Stampbox | undefined;
};

export function createStampLookup(stamps: Stampbox[] | undefined): StampLookup {
  const regular = new Map<number, Stampbox>();
  const special = new Map<string, Stampbox>();
  for (const stamp of stamps ?? []) {
    if (isSpecialStamp(stamp)) special.set(stamp.ID.slice(0, 8), stamp);
    else regular.set(Number(stamp.number), stamp);
  }
  return { ready: !!stamps, regular: (number) => regular.get(Number(number)), special: (key) => special.get(String(key)) };
}

const StampLookupContext = createContext<StampLookup>(createStampLookup(undefined));
export const useStampLookup = () => useContext(StampLookupContext);

/** Answers only carry numbers. Names, photos and links come from the stamps the app knows anyway. */
export function StampLookupProvider({ children }: React.PropsWithChildren) {
  const { isAuthenticated } = useAuth();
  const own = useFilteredStampsOverviewQuery('validToday', { enabled: isAuthenticated });
  const guest = useGuestFilteredStampsOverviewQuery('validToday', { enabled: !isAuthenticated });
  const stamps = (isAuthenticated ? own : guest).data?.stamps;
  const lookup = useMemo(() => createStampLookup(stamps), [stamps]);
  return <StampLookupContext.Provider value={lookup}>{children}</StampLookupContext.Provider>;
}
