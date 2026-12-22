import { useSegments } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/lib/auth';
import { saveMapResume, setMapOpen, setMapResumeOwner } from '@/lib/map-resume';
import { isStaticWebsite } from '@/lib/static-website';

/** Null until the session and its profile are known. */
export function useMapResumeOwner() {
  const { currentUserProfile, isAuthenticated, isLoading } = useAuth();
  if (isLoading || isStaticWebsite) return null;
  return isAuthenticated ? currentUserProfile?.id ?? null : 'guest';
}

/** Tracks whether the main map is the open screen, so a restart can continue there. */
export function MapResumeTracker() {
  const owner = useMapResumeOwner();
  const [root, tab] = useSegments() as string[];
  // The start route only decides where to go and must not touch the stored region.
  const isMapOpen = root ? root === '(tabs)' && tab === 'map' : null;

  useEffect(() => { setMapResumeOwner(owner); }, [owner]);
  useEffect(() => {
    if (isMapOpen !== null && !isStaticWebsite) setMapOpen(isMapOpen);
  }, [isMapOpen, owner]);
  useEffect(() => {
    // The 24 hours count from leaving the app, not from the last map movement.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void saveMapResume();
    });
    return () => subscription.remove();
  }, []);

  return null;
}
