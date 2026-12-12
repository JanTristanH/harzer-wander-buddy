import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

type Visits = { userId: string; ids: ReadonlySet<string> | null };
const listeners = new Set<(visits: Visits) => void>();
let pending = Promise.resolve();

async function readVisits(userId: string) {
  const raw = await AsyncStorage.getItem('@hwb:dog-visits:' + userId);
  const values: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(values) || !values.every(id => typeof id === 'string')) {
    throw new Error('Ungültige Hundebesuche');
  }
  return new Set<string>(values);
}

// Serialize read-modify-write across stacked detail screens.
export function setDogVisit(userId: string, stampId: string, visited: boolean) {
  const write = pending.then(async () => {
    const ids = await readVisits(userId);
    if (visited) ids.add(stampId);
    else ids.delete(stampId);
    await AsyncStorage.setItem('@hwb:dog-visits:' + userId, JSON.stringify([...ids]));
    listeners.forEach(listener => listener({ userId, ids }));
  });
  pending = write.catch(() => {});
  return write;
}

export function useDogVisits(userId?: string) {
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
    readVisits(userId).then(ids => {
      if (loading) update({ userId, ids });
    }).catch(() => {
      if (loading) update({ userId, ids: null });
    });
    return () => {
      loading = false;
      listeners.delete(update);
    };
  }, [userId]);
  return visits?.userId === userId ? visits?.ids : undefined;
}
