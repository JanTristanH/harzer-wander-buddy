import { createContext, useContext } from 'react';

import type { Stampbox } from '@/lib/api';
import type { OfflineVisit } from '@/lib/offline-visit-queue';

export type OfflineVisitsValue = {
  isNative: boolean;
  canRecord: boolean;
  userId?: string;
  entries: readonly OfflineVisit[];
  /** Uploaded visits whose server data is still being reloaded. */
  uploaded?: readonly OfflineVisit[];
  confirmedByQuery?: ReadonlyMap<string, readonly OfflineVisit[]>;
  clearConfirmation?(visitId: string): void;
  syncing: boolean;
  storageError: string | null;
  /** Records into the primary booklet, or into another one when its ID is given. */
  /** Resolves with the ID of the locally saved visit. */
  record(stamp: Stampbox, otherBookletId?: string): Promise<string>;
  retry(): Promise<void>;
  discard(id: string): Promise<void>;
};

export const OfflineVisitsContext = createContext<OfflineVisitsValue>({
  isNative: false, canRecord: false, entries: [], syncing: false, storageError: null,
  record: async () => { throw new Error('Lokaler Besuchsspeicher ist nicht bereit.'); },
  retry: async () => undefined,
  discard: async () => undefined,
});

export function useOfflineVisits() { return useContext(OfflineVisitsContext); }
