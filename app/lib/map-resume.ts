import AsyncStorage from '@react-native-async-storage/async-storage';

import type { MapViewportRegion } from '@/lib/map-viewport';

const STORAGE_KEY = '@hwb:map-resume';
const RESUME_WINDOW_MS = 24 * 60 * 60 * 1000;
/** About 11 m: enough to restore the view without keeping an exact position. */
const COORDINATE_PRECISION = 4;

let lastRegion: MapViewportRegion | null = null;
let owner: string | null = null;
let isMapOpen = false;
let hasReadStartRegion = false;
// A redirect, deep link or account switch also invalidates a read already in flight.
let startCancelled = false;
let pendingWrite: Promise<void> = Promise.resolve();

// Serialized, so a late save cannot bring back a region that was just cleared.
function queueWrite(operation: () => Promise<void>) {
  pendingWrite = pendingWrite.then(operation).catch(() => undefined);
  return pendingWrite;
}

const round = (value: number) => Number(value.toFixed(COORDINATE_PRECISION));

function parseRegion(value: unknown): MapViewportRegion | null {
  const { latitude, longitude, latitudeDelta, longitudeDelta } = (value ?? {}) as MapViewportRegion;
  const isValid = [latitude, longitude, latitudeDelta, longitudeDelta].every(Number.isFinite) &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 &&
    latitudeDelta > 0 && latitudeDelta <= 180 && longitudeDelta > 0 && longitudeDelta <= 360;
  return isValid ? { latitude, longitude, latitudeDelta, longitudeDelta } : null;
}

/** Region the map was last left at in this app session. */
export const getLastMapRegion = () => lastRegion;

export function rememberMapRegion(region: MapViewportRegion) {
  lastRegion = region;
  void saveMapResume();
}

/** Overwrites the single stored region while the map is the open screen. */
export function saveMapResume() {
  if (!isMapOpen || !owner || !lastRegion) return pendingWrite;
  const record = JSON.stringify({
    owner,
    savedAt: Date.now(),
    region: {
      latitude: round(lastRegion.latitude),
      longitude: round(lastRegion.longitude),
      latitudeDelta: round(lastRegion.latitudeDelta),
      longitudeDelta: round(lastRegion.longitudeDelta),
    },
  });
  return queueWrite(() => AsyncStorage.setItem(STORAGE_KEY, record));
}

const clearMapResume = () => queueWrite(() => AsyncStorage.removeItem(STORAGE_KEY));

/** Null while the account is still unknown. A different account never inherits the region. */
export function setMapResumeOwner(nextOwner: string | null) {
  if (!nextOwner || nextOwner === owner) return;
  const isSwitch = owner !== null;
  owner = nextOwner;
  if (!isSwitch) return;
  startCancelled = true;
  lastRegion = null;
  void clearMapResume();
}

/** Opening any other screen makes the next start a normal one. */
export function setMapOpen(open: boolean) {
  startCancelled = true;
  isMapOpen = open;
  void (open ? saveMapResume() : clearMapResume());
}

/**
 * Whether this launch should continue on the map. Answers only once per launch and
 * consumes the record; the opened map stores its region again.
 */
export async function resumeMapRegion(currentOwner: string): Promise<boolean> {
  if (hasReadStartRegion || startCancelled) return false;
  hasReadStartRegion = true;
  try {
    await pendingWrite;
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw || startCancelled || (owner && owner !== currentOwner)) return false;
    void clearMapResume();
    const record = JSON.parse(raw);
    const age = Date.now() - record?.savedAt;
    const region = parseRegion(record?.region);
    if (!region || record.owner !== currentOwner || !(age >= 0 && age < RESUME_WINDOW_MS)) return false;
    lastRegion = region;
    return true;
  } catch {
    return false;
  }
}
