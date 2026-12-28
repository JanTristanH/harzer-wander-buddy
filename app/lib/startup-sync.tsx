import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useConnectivity } from '@/lib/connectivity';
import { runCoreOfflineSync } from '@/lib/core-offline-sync';

const RETRY_AFTER_MS = 30_000;
const RETRY_AFTER_MAX_MS = 5 * 60_000;

export function CoreOfflineSyncBridge() {
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const { accessToken, currentUserProfile, getValidAccessToken, isAuthenticated, isLoading } = useAuth();
  const { isOnline } = useConnectivity();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const userId = claims?.sub;
  const lastStart = useRef<{ userId: string; token: string } | null>(null);
  const live = useRef({ userId, isAuthenticated, isOnline });
  live.current = { userId, isAuthenticated, isOnline };
  const mounted = useRef(true);
  const failedRuns = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(retryTimer.current); };
  }, []);

  useEffect(() => {
    if (isRestoring || isLoading || !isAuthenticated || !accessToken || !userId || !isOnline) {
      lastStart.current = null;
      failedRuns.current = 0;
      clearTimeout(retryTimer.current);
      return;
    }
    if (lastStart.current?.userId === userId && lastStart.current.token === accessToken) return;
    lastStart.current = { userId, token: accessToken };
    clearTimeout(retryTimer.current);
    const current = () => mounted.current && live.current.isAuthenticated
      && live.current.isOnline && live.current.userId === userId;
    void (async () => {
      // Join the auth provider's refresh instead of sending an expired startup token.
      const token = await getValidAccessToken();
      if (!token || !current()) return;
      await runCoreOfflineSync({
        queryClient, accessToken: token, userId,
        currentUserProfile: currentUserProfile?.id === userId ? currentUserProfile : null,
        isSessionCurrent: current,
      });
      failedRuns.current = 0;
    })().catch(error => {
      if (current()) {
        lastStart.current = null;
        console.warn('Failed to run core offline sync', error);
        // Everything loaded so far is reused, so each run completes more of the offline data.
        clearTimeout(retryTimer.current);
        retryTimer.current = setTimeout(() => setRetry(value => value + 1),
          Math.min(RETRY_AFTER_MAX_MS, RETRY_AFTER_MS * 2 ** failedRuns.current++));
      }
    });
  }, [accessToken, currentUserProfile, getValidAccessToken, isAuthenticated, isLoading,
    isOnline, isRestoring, queryClient, retry, userId]);
  return null;
}
