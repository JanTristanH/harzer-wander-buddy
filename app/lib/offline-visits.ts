import { createContext, useContext } from 'react';

import type { StampBooklet, Stampbox } from '@/lib/api';
import type { OfflineVisit } from '@/lib/offline-visit-queue';

/** Stamping in the number overview of a booklet, on all platforms. */
export type QuickVisits = {
  ready: boolean;
  /** Resolves once the visit is stored on this device; the upload follows bundled. */
  record(visit: { id: string; stamp: Stampbox; visitedAt: string }, booklet: Pick<StampBooklet, 'ID' | 'isPrimary'>): Promise<void>;
  mayBeSent(id: string): boolean;
  /** See `OfflineVisitQueue.withdraw`. */
  withdraw(id: string): Promise<boolean>;
  /** Puts a withdrawn visit back unchanged because the server did not delete it. */
  restore(entry: OfflineVisit): Promise<void>;
  /** Forgets visits deleted on the server and reloads the visit data once stamping pauses. */
  deleted(ids: readonly string[]): void;
  /** The overview was left: uploads and reloads at once and reports new badges in one message. */
  finish(): void;
};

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
  quick?: QuickVisits;
};

export const OfflineVisitsContext = createContext<OfflineVisitsValue>({
  isNative: false, canRecord: false, entries: [], syncing: false, storageError: null,
  record: async () => { throw new Error('Lokaler Besuchsspeicher ist nicht bereit.'); },
  retry: async () => undefined,
  discard: async () => undefined,
});

export function useOfflineVisits() { return useContext(OfflineVisitsContext); }
