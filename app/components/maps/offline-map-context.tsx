import { createContext, useContext, useEffect, useId, type ReactNode } from 'react';
import type { ImageSourcePropType } from 'react-native';
import type { LatLng } from 'react-native-maps';

export type OfflineMarker = {
  coordinate: LatLng;
  image?: ImageSourcePropType;
  /** Number drawn on a pin image that has none of its own. */
  label?: string;
  /** Drawn as a view when there is no image, e.g. the order badges of a tour. */
  children?: ReactNode;
  selected: boolean;
  notice: boolean;
  zIndex: number;
  onPress?: () => void;
};
export type OfflineLine = { coordinates: LatLng[]; color: string; width: number; order: number };

/** Collects the markers and lines below a map, so that MapLibre can draw them as map layers. */
export class OfflineMapRegistry {
  readonly markers = new Map<string, OfflineMarker>();
  readonly lines = new Map<string, OfflineLine>();
  private version = 0;
  private scheduled = false;
  private listeners = new Set<() => void>();

  getVersion = () => this.version;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  /** Hundreds of markers register in one commit; redraw the layers once for all of them. */
  changed() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.version++;
      this.listeners.forEach(listener => listener());
    });
  }
}

export const OfflineMapContext = createContext<OfflineMapRegistry | null>(null);

function useEntry<T>(entries: Map<string, T>, registry: OfflineMapRegistry, entry: T) {
  const id = useId();
  useEffect(() => {
    entries.set(id, entry);
    registry.changed();
  });
  useEffect(() => () => {
    entries.delete(id);
    registry.changed();
  }, [entries, id, registry]);
}

export function OfflineMarkerEntry({ registry, ...marker }: OfflineMarker & { registry: OfflineMapRegistry }) {
  useEntry(registry.markers, registry, marker);
  return null;
}

export function OfflineLineEntry({ registry, ...line }: OfflineLine & { registry: OfflineMapRegistry }) {
  useEntry(registry.lines, registry, line);
  return null;
}

export const useOfflineMapRegistry = () => useContext(OfflineMapContext);
