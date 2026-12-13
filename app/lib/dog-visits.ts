import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { registerOfflineCache } from './offline-cache-registry';

export type DogVisit = { id: string; stampId: string; visitedAt?: string };
type Profile = { name: string; picture?: string; frame?: string };
export type DogPass = Profile & { shared: boolean; history: DogVisit[] };
export type DogChange =
  | ({ type: 'profile'; migrate?: boolean } & Profile)
  | ({ type: 'add' } & DogVisit)
  | { type: 'edit'; id: string; visitedAt: string }
  | { type: 'delete'; id: string };
type Cache = { base: DogPass; changes: DogChange[] };
type Snapshot = { owner: string; pass: DogPass | null; pending: boolean };
const listeners = new Set<(snapshot: Snapshot) => void>();
const cacheKey = (owner: string) => '@hwb:dog-pass:' + owner;
const legacyKeys = (owner: string) => ['@hwb:dog-profile:', '@hwb:dog-name:', '@hwb:dog-visits:'].map(prefix => prefix + owner);
let pending = Promise.resolve();
function serialized<T>(task: () => Promise<T>) {
  const result = pending.then(task);
  pending = result.then(() => {}, () => {});
  return result;
}

async function load(owner: string): Promise<Cache> {
  const raw = await AsyncStorage.getItem(cacheKey(owner));
  if (raw) return JSON.parse(raw);
  const [profile, name, visits] = await Promise.all(legacyKeys(owner).map(key => AsyncStorage.getItem(key)));
  const previous = profile ? JSON.parse(profile) : { name };
  const changes: DogChange[] = [];
  if (previous.name) changes.push({ ...previous, type: 'profile', migrate: true });
  for (const entry of JSON.parse(visits ?? '[]')) {
    const visit = typeof entry === 'string' ? { id: 'legacy-' + entry, stampId: entry } : entry;
    if (typeof visit?.id !== 'string' || typeof visit.stampId !== 'string') throw new Error('Ungültiger Hundebesuch');
    changes.push({ ...visit, type: 'add' });
  }
  return { base: { name: '', shared: false, history: [] }, changes };
}

function snapshot(owner: string, { base, changes }: Cache): Snapshot {
  const pass = { ...base };
  const visits = new Map(base.history.map(entry => [entry.id, entry]));
  for (const change of changes) {
    switch (change.type) {
      case 'profile':
        pass.name = change.name;
        pass.picture = change.picture;
        pass.frame = change.frame;
        break;
      case 'delete': visits.delete(change.id); break;
      case 'add': visits.set(change.id, { id: change.id, stampId: change.stampId, visitedAt: change.visitedAt }); break;
      case 'edit': {
        const visit = visits.get(change.id);
        if (visit) visits.set(change.id, { ...visit, visitedAt: change.visitedAt });
      }
    }
  }
  pass.history = [...visits.values()];
  return { owner, pass, pending: changes.length > 0 };
}

async function store(owner: string, cache: Cache) {
  await AsyncStorage.setItem(cacheKey(owner), JSON.stringify(cache));
  const next = snapshot(owner, cache);
  listeners.forEach(listener => listener(next));
}

export function changeDogPass(owner: string, change: DogChange) {
  return serialized(async () => {
    const cache = await load(owner);
    cache.changes.push(change);
    await store(owner, cache);
  });
}

export function readDogVisits(owner: string) {
  return serialized(async () => snapshot(owner, await load(owner)).pass!.history);
}

export function addDogVisit(owner: string, stampId: string, visitedAt = new Date().toISOString()) {
  return changeDogPass(owner, { type: 'add', stampId, visitedAt, id: `${Date.now()}-${Math.random()}` });
}

export function editDogVisit(owner: string, id: string, visitedAt: string | null) {
  return changeDogPass(owner, visitedAt === null ? { type: 'delete', id } : { type: 'edit', id, visitedAt });
}

export type DogRequest = DogChange | { type: 'share'; shared: boolean };
type Send = (changes: DogRequest[]) => Promise<DogPass>;
const flights = new Map<string, Promise<void>>();
const epochs = new Map<string, number>();

export function registerDogCache(owner: string) {
  registerOfflineCache({ clear: () => serialized(async () => {
    epochs.set(owner, (epochs.get(owner) ?? 0) + 1);
    flights.delete(owner);
    await AsyncStorage.multiRemove([cacheKey(owner), ...legacyKeys(owner)]);
  }) });
}

export function syncDogPass(owner: string, send: Send, shared?: boolean): Promise<void> {
  const current = flights.get(owner);
  // Sharing requires a fresh server acknowledgement and must never be replayed offline.
  if (current && shared === undefined) return current;
  const epoch = epochs.get(owner);
  const run = async () => {
    if (current) await current;
    let more = true;
    let visibility = shared;
    while (more && epoch === epochs.get(owner)) {
      const changes = await serialized(async () => (await load(owner)).changes);
      // Keep picture uploads in separate batches and preserve edits made during the request.
      const nextProfile = changes.findIndex((change, i) => i > 0 && change.type === 'profile');
      const batch = changes.slice(0, nextProfile < 0 ? 250 : Math.min(nextProfile, 250));
      const finalBatch = batch.length === changes.length;
      const changeVisibility = finalBatch && visibility !== undefined;
      const base = await send(changeVisibility ? [...batch, { type: 'share', shared: visibility! }] : batch);
      if (changeVisibility && base?.shared !== visibility) throw new Error('Freigabe nicht bestätigt.');
      if (changeVisibility) visibility = undefined;
      if (!base || typeof base.name !== 'string' || !Array.isArray(base.history) || typeof base.shared !== 'boolean') {
        throw new Error('Keine Bestätigung für den Wanderpass.');
      }
      more = await serialized(async () => {
        if (epoch !== epochs.get(owner)) return false;
        const latest = await load(owner);
        const remaining = latest.changes.slice(batch.length);
        await store(owner, { base, changes: remaining });
        await AsyncStorage.multiRemove(legacyKeys(owner));
        return remaining.length > 0;
      });
    }
  };
  const flight = run().finally(() => { if (flights.get(owner) === flight) flights.delete(owner); });
  flights.set(owner, flight);
  return flight;
}

export function useDogSnapshot(owner?: string) {
  const [current, setCurrent] = useState<Snapshot>();
  useEffect(() => {
    if (!owner) return;
    let active = true;
    function update(value: Snapshot) { if (active && value.owner === owner) setCurrent(value); }
    listeners.add(update);
    void serialized(async () => update(snapshot(owner, await load(owner))))
      .catch(() => update({ owner, pass: null, pending: false }));
    return () => { active = false; listeners.delete(update); };
  }, [owner]);
  return current?.owner === owner ? current : undefined;
}

export function useDogHistory(owner?: string) {
  const pass = useDogSnapshot(owner)?.pass;
  return pass && pass.history;
}

export function useDogVisits(owner?: string) {
  const entries = useDogHistory(owner);
  return useMemo(() => entries && new Set(entries.map(entry => entry.stampId)), [entries]);
}
