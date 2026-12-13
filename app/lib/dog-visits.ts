import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';

export type DogVisit = { id: string; stampId: string; visitedAt?: string };
type Visits = { userId: string; entries: DogVisit[] | null };
const listeners = new Set<(visits: Visits) => void>();
let pending = Promise.resolve();

export async function readDogVisits(userId: string): Promise<DogVisit[]> {
  const raw = await AsyncStorage.getItem('@hwb:dog-visits:' + userId);
  const values: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(values)) throw new Error('Ungültige Hundebesuche');
  return values.map(value => {
    // Older passes stored only the stamp ID. Keep their dates unknown.
    if (typeof value === 'string') return { id: 'legacy-' + value, stampId: value };
    if (typeof value?.id !== 'string' || typeof value.stampId !== 'string' ||
      (value.visitedAt !== undefined && !Number.isFinite(Date.parse(value.visitedAt)))) {
      throw new Error('Ungültiger Hundebesuch');
    }
    return value;
  });
}

function updateVisits(userId: string, change: (entries: DogVisit[]) => DogVisit[]) {
  const write = pending.then(async () => {
    const entries = change(await readDogVisits(userId));
    await AsyncStorage.setItem('@hwb:dog-visits:' + userId, JSON.stringify(entries));
    listeners.forEach(listener => listener({ userId, entries }));
  });
  pending = write.catch(() => {});
  return write;
}

export function addDogVisit(userId: string, stampId: string, visitedAt = new Date().toISOString()) {
  return updateVisits(userId, entries => [
    ...entries, { stampId, visitedAt, id: `${Date.now()}-${Math.random()}` },
  ]);
}

export function editDogVisit(userId: string, id: string, visitedAt: string | null) {
  return updateVisits(userId, entries => visitedAt === null
    ? entries.filter(entry => entry.id !== id)
    : entries.map(entry => entry.id === id ? { ...entry, visitedAt } : entry));
}

export function useDogHistory(userId?: string) {
  const [visits, setVisits] = useState<Visits>();
  useEffect(() => {
    if (!userId) return;
    let loading = true;
    const update = (next: Visits) => {
      if (next.userId !== userId) return;
      loading = false;
      setVisits(next);
    };
    listeners.add(update);
    readDogVisits(userId).then(entries => {
      if (loading) update({ userId, entries });
    }).catch(() => {
      if (loading) update({ userId, entries: null });
    });
    return () => {
      loading = false;
      listeners.delete(update);
    };
  }, [userId]);
  return visits?.userId === userId ? visits?.entries : undefined;
}

export function useDogVisits(userId?: string) {
  const entries = useDogHistory(userId);
  return useMemo(() => entries && new Set(entries.map(entry => entry.stampId)), [entries]);
}
