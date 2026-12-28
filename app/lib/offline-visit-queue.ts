import { registerOfflineCache } from '@/lib/offline-cache-registry';
import type { Stampbox } from '@/lib/api';

export type OfflineVisit = {
  id: string;
  stamp: Stampbox;
  visitedAt: string;
  /** The booklet chosen when stamping; without it the server uses the primary booklet. */
  bookletId?: string;
  /** Set for a stamp outside the primary booklet, which does not count for progress. */
  otherBooklet?: boolean;
  /** Set in the number overview of a booklet: sent in bundles and saved without a celebration. */
  quick?: boolean;
  /** Set on `quick` visits before their first upload, so a restart does not forget that the server may have them. */
  attempted?: boolean;
  status: 'pending' | 'failed';
};

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

/** `split` asks for the same visits one by one, so a single rejected visit does not hold back the others. */
export type BundleResult = 'sent' | 'split' | 'stopped';
const BUNDLE_SIZE = 100;

// This outbox is independent of the expiring query cache. Credentials are never stored here.
export class OfflineVisitQueue {
  entries: readonly OfflineVisit[] = [];
  syncing = false;
  private writes: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  // Visits an upload has started for: the server may know them even if no answer arrived.
  private attempted = new Set<string>();
  private withdrawn = new Set<string>();

  constructor(private storage: Storage, private key: string, readonly userId?: string) { registerOfflineCache(this); }

  clear() { return this.serialize(() => this.save([])); }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify() { this.listeners.forEach((listener) => listener()); }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writes.then(work);
    this.writes = next.catch(() => undefined);
    return next;
  }

  async load() {
    return this.serialize(async () => {
      const raw = await this.storage.getItem(this.key);
      const parsed = raw ? JSON.parse(raw) : { version: 1, entries: [] };
      if (parsed.version !== 1 || !Array.isArray(parsed.entries) || parsed.entries.some((entry: OfflineVisit) =>
        !entry || typeof entry.id !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(entry.id) ||
        typeof entry.stamp?.ID !== 'string' || !entry.stamp.ID || typeof entry.stamp.name !== 'string' ||
        typeof entry.visitedAt !== 'string' || !Number.isFinite(Date.parse(entry.visitedAt)) ||
        !['pending', 'failed'].includes(entry.status)
      )) throw new Error('Der lokale Besuchsspeicher konnte nicht gelesen werden.');
      // Earlier versions gave up when the remembered primary booklet was gone. Try these once per
      // start; a visit the server still rejects becomes visible as failed again.
      this.entries = parsed.entries.map((entry: OfflineVisit) =>
        entry.status === 'failed' && entry.bookletId && !entry.otherBooklet ? { ...entry, status: 'pending' } : entry);
      // The app may have closed before the answer to an upload arrived.
      for (const entry of this.entries) if (!entry.quick || entry.attempted) this.attempted.add(entry.id);
      this.notify();
    });
  }

  private async save(entries: readonly OfflineVisit[]) {
    await this.storage.setItem(this.key, JSON.stringify({ version: 1, entries }));
    this.entries = entries;
    this.notify();
  }

  async add(entry: OfflineVisit) {
    this.withdrawn.delete(entry.id);
    return this.serialize(async () => {
      if (!this.entries.some((item) => item.id === entry.id)) {
        // A visit that is set again may have reached the server before it was taken back.
        await this.save([...this.entries, this.attempted.has(entry.id) ? { ...entry, attempted: true } : entry]);
      }
    });
  }

  async retry() {
    return this.serialize(() => this.save(this.entries.map((entry) => ({ ...entry, status: 'pending' }))));
  }

  async discard(id: string) {
    // Do not discard an in-flight upload: it may already have reached the server.
    if (this.syncing) return;
    return this.serialize(() => this.save(this.entries.filter((entry) => entry.id !== id)));
  }

  /** Whether the server may have received the visit. */
  mayBeSent(id: string) { return this.attempted.has(id); }

  /**
   * Takes a visit back, also while an upload is running. Resolves with false if the server may
   * have received it, so that the caller deletes it there as well.
   */
  async withdraw(id: string): Promise<boolean> {
    const unsent = !this.attempted.has(id);
    while (!unsent && this.syncing) await this.idle();
    // From here on no upload picks it up.
    this.withdrawn.add(id);
    try {
      await this.serialize(async () => {
        if (this.entries.some((entry) => entry.id === id)) await this.save(this.entries.filter((entry) => entry.id !== id));
      });
    } catch (error) {
      this.withdrawn.delete(id);
      throw error;
    }
    return unsent;
  }

  private idle() {
    return new Promise<void>((resolve) => {
      const unsubscribe = this.subscribe(() => {
        if (!this.syncing) { unsubscribe(); resolve(); }
      });
    });
  }

  async flush(
    send: (entry: OfflineVisit) => Promise<boolean>,
    shouldContinue: () => boolean,
    isPermanent: (error: unknown) => boolean,
    sendBundle?: (entries: OfflineVisit[]) => Promise<BundleResult>,
  ) {
    if (this.syncing) return;
    this.syncing = true;
    this.notify();
    let bundling = Boolean(sendBundle);
    try {
      while (shouldContinue()) {
        const waiting = this.entries.filter((item) => item.status === 'pending' && !this.withdrawn.has(item.id));
        const entry = waiting[0];
        if (!entry) break;
        const bundle = bundling && entry.quick ? waiting.filter((item) => item.quick).slice(0, BUNDLE_SIZE) : [];
        const uploading = new Set((bundle.length > 1 ? bundle : [entry]).map((item) => item.id));
        uploading.forEach((id) => this.attempted.add(id));
        if (entry.quick && waiting.some((item) => uploading.has(item.id) && !item.attempted)) {
          await this.serialize(() => this.save(this.entries.map((item) => uploading.has(item.id) ? { ...item, attempted: true } : item)));
        }
        if (sendBundle && bundle.length > 1) {
          const result = await sendBundle(bundle);
          if (result === 'stopped') break;
          if (result === 'split') { bundling = false; continue; }
          const sent = new Set(bundle.map((item) => item.id));
          await this.serialize(() => this.save(this.entries.filter((item) => !sent.has(item.id))));
          continue;
        }
        try {
          if (!await send(entry)) break;
        } catch (error) {
          if (!isPermanent(error)) break; // Network/auth failures remain retryable.
          await this.serialize(() => this.save(this.entries.map((item) =>
            item.id === entry.id ? { ...item, status: 'failed' } : item
          )));
          continue;
        }
        // Persist acknowledgement before removing the local overlay. A failed save
        // leaves the same stable ID available for a safe retry after a restart.
        await this.serialize(() => this.save(this.entries.filter((item) => item.id !== entry.id)));
      }
    } finally {
      this.syncing = false;
      this.notify();
    }
  }
}
