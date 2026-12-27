import NetInfo, { type NetInfoState, useNetInfo } from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { appConfig } from '@/lib/config';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

type ConnectivityContextValue = {
  isReady: boolean;
  isOnline: boolean;
  isOffline: boolean;
};

const ConnectivityContext = createContext<ConnectivityContextValue | null>(null);

let hasConfiguredOnlineManager = false;

function isStateOnline(state: NetInfoState | null | undefined) {
  if (!state) {
    return false;
  }

  // A cold start has null connection fields. Do not start requests or discard
  // cached credentials until a connection has actually been observed.
  return state.isConnected === true && state.isInternetReachable === true;
}

export function configureQueryOnlineManager() {
  if (hasConfiguredOnlineManager) {
    return;
  }

  if (Platform.OS === 'web') {
    // The production CSP blocks NetInfo's default Google probe.
    NetInfo.configure({
      reachabilityUrl: `${appConfig.backendUrl.replace(/\/+$/, '')}/health`,
      reachabilityMethod: 'HEAD',
      reachabilityTest: async response => response.status === 200,
    });
  }

  onlineManager.setEventListener((setOnline) => {
    setOnline(false);
    return NetInfo.addEventListener((state) => {
      setOnline(isStateOnline(state));
    });
  });

  hasConfiguredOnlineManager = true;
}

export async function isDeviceOnline() {
  const state = await NetInfo.fetch();
  return isStateOnline(state);
}

export function ConnectivityProvider({ children }: React.PropsWithChildren) {
  const netInfo = useNetInfo();

  const value = useMemo<ConnectivityContextValue>(() => {
    const isOnline = isStateOnline(netInfo);
    return {
      isReady: netInfo.isConnected === false || (netInfo.isConnected === true && netInfo.isInternetReachable !== null),
      isOnline,
      isOffline: !isOnline,
    };
  }, [netInfo]);

  return <ConnectivityContext.Provider value={value}>{children}</ConnectivityContext.Provider>;
}

export function useConnectivity() {
  const context = useContext(ConnectivityContext);
  if (!context) {
    throw new Error('useConnectivity must be used inside ConnectivityProvider');
  }

  return context;
}

/** Online without mobile data or another metered connection. Unknown counts as metered. */
export function useUnmeteredConnection() {
  const netInfo = useNetInfo();
  return isStateOnline(netInfo) && netInfo.type !== 'cellular'
    && netInfo.details?.isConnectionExpensive === false;
}

const OFFLINE_AFTER_MS = 1500;
const ONLINE_AFTER_MS = 6000;

/**
 * For changes the user sees at once, such as another map. Reports a lost connection only
 * after it lasted a moment, and a restored one only once it holds, so that a weak signal
 * does not make the screen jump back and forth. An unknown state counts as online.
 * `offline` is the current state, which already moves the layout by showing the offline banner.
 */
export function useSteadyConnectivity() {
  const context = useContext(ConnectivityContext);
  const offline = Boolean(context?.isReady && context.isOffline);
  const [confirmed, setConfirmed] = useState(offline);
  useEffect(() => {
    if (offline === confirmed) return;
    const timeout = setTimeout(() => setConfirmed(offline), offline ? OFFLINE_AFTER_MS : ONLINE_AFTER_MS);
    return () => clearTimeout(timeout);
  }, [confirmed, offline]);
  return { offline, confirmedOffline: confirmed };
}
