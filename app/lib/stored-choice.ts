import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

/** One persisted choice from a fixed list, shared by every mounted screen. */
export function createStoredChoice<T extends string>(storageKey: string, isValid: (value: string) => value is T,
  defaultValue: () => T, serverValue: T) {
  let current: T | undefined;
  let loading: Promise<boolean> | undefined;
  const listeners = new Set<() => void>();

  function publish(value: T) {
    current = value;
    listeners.forEach((listener) => listener());
  }

  /** Resolves to whether the storage could be read; never rejects. */
  function load() {
    loading ??= AsyncStorage.getItem(storageKey).then((value) => {
      if (value && isValid(value)) publish(value);
      return true;
    }).catch(() => {
      // Keep the default and allow a later mount to retry reading storage.
      loading = undefined;
      return false;
    });
    return loading;
  }

  async function set(value: T) {
    await load();
    await AsyncStorage.setItem(storageKey, value);
    publish(value);
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function useChoice() {
    const value = useSyncExternalStore(subscribe, () => current ?? defaultValue(), () => serverValue);
    useEffect(() => { void load(); }, []);
    return value;
  }

  return { load, set, useChoice };
}
