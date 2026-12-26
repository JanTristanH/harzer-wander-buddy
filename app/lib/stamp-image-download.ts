import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useUnmeteredConnection } from '@/lib/connectivity';
import { autoSaveImages, previewUrls } from '@/lib/offline-stamp-images';
import { queryKeys, type StampsOverviewData } from '@/lib/queries';
import { isSpecialStamp } from '@/lib/stamp-catalog';

/** Leaves the start, the first map and the core sync to themselves. */
export const IMAGE_DOWNLOAD_DELAY_MS = 8000;

/** Downloads the title image of every regular stamp once the app is in use. Native only. */
export function StampImageDownloadBridge() {
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const { isAuthenticated, isLoading } = useAuth();
  const userId = useIdTokenClaims<{ sub?: string }>()?.sub;
  const isUnmetered = useUnmeteredConnection();
  const [inForeground, setInForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', status => {
      if (status !== 'inactive') setInForeground(status === 'active');
    });
    return () => subscription.remove();
  }, []);

  // Only read what the map, the list or the core sync loaded, without a request of its own.
  const catalog = useSyncExternalStore(
    useCallback(listener => queryClient.getQueryCache().subscribe(listener), [queryClient]),
    () => queryClient.getQueryData<StampsOverviewData>(
      queryKeys.stampsOverviewByFilter(isAuthenticated ? userId : undefined, 'validToday')),
  );
  // A new visit changes the catalog but not the images; it must not restart the download.
  const urlList = useMemo(() => previewUrls((catalog?.stamps ?? []).filter(stamp => !isSpecialStamp(stamp))).join('\n'), [catalog]);

  const ready = !isRestoring && !isLoading && isUnmetered && inForeground && urlList !== '';
  useEffect(() => {
    if (!ready) return;
    const request = new AbortController();
    const timer = setTimeout(() => { void autoSaveImages(urlList.split('\n'), request); }, IMAGE_DOWNLOAD_DELAY_MS);
    return () => { clearTimeout(timer); request.abort(); };
  }, [ready, urlList]);
  return null;
}
