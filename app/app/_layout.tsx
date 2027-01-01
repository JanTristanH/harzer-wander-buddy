import { ControlGlassProvider } from '@/components/control-glass';
import { MotionPreference } from '@/hooks/motion-preference';
import { MapResumeTracker } from '@/hooks/use-map-resume';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { NativeOfflineNotesProvider } from '@/lib/offline-notes';
import { LaunchScreenHost } from '@/components/launch-screen';
import { StampingSuccessHost } from '@/components/stamping-success-host';
import {
  focusManager,
} from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { DarkTheme, DefaultTheme, getFocusedRouteNameFromRoute, ThemeProvider } from 'expo-router/react-navigation';
import { ErrorBoundary as RouterErrorBoundary, type ErrorBoundaryProps, Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { AppState, type AppStateStatus, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { NativeOfflineVisitsProvider } from '@/lib/native-offline-visits';
import { AppAnnouncementHost } from '@/components/app-announcement-host';
import { AppUpdatePromptHost } from '@/components/app-update-prompt-host';
import { BookletChoiceProvider } from '@/components/booklet-choice-provider';
import { OfflineVisitStatus } from '@/components/offline-visit-status';
import { PreviewDiagnosticsBridge } from '@/components/preview-diagnostics-bridge';
import { ThemeContext, useChosenTheme } from '@/hooks/use-theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useLegacyAccountOffer } from '@/lib/legacy-account';
import { isColdStart } from '@/lib/cold-start';
import { ConnectivityProvider, configureQueryOnlineManager } from '@/lib/connectivity';
import { CoreOfflineSyncBridge } from '@/lib/startup-sync';
import { StampImageDownloadBridge } from '@/lib/stamp-image-download';
import { HikingGroupProvider } from '@/lib/hiking-group';
import { queryPersistOptions } from '@/lib/query-persistence';
import { queryClient } from '@/lib/query-client';
import { recordPreviewEvent } from '@/lib/preview-diagnostics';

export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => {
    void recordPreviewEvent('react.render_error', props.error.stack || props.error.message, 'error');
  }, [props.error]);
  return <RouterErrorBoundary {...props} />;
}

// Configure before child queries mount; a late effect can leak guest requests
// while the native connection state is still unknown. Skip server-side rendering.
if (Platform.OS !== 'web' || typeof window !== 'undefined') {
  configureQueryOnlineManager();
}

const WEB_DOCUMENT_STYLE_TAG_ID = 'hwb-web-document-behavior';
const WEB_DOCUMENT_CSS = `
@media (pointer: coarse) {
  html,
  body {
    overflow-x: hidden !important;
    overflow-y: auto !important;
    overscroll-behavior-y: none;
    -webkit-overflow-scrolling: touch;
  }

  body::after {
    content: '';
    display: block;
    height: 1px;
    width: 1px;
  }
}
`;

function WebDocumentBehavior() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      return undefined;
    }

    if (document.getElementById(WEB_DOCUMENT_STYLE_TAG_ID)) {
      return undefined;
    }

    const styleTag = document.createElement('style');
    styleTag.id = WEB_DOCUMENT_STYLE_TAG_ID;
    styleTag.textContent = WEB_DOCUMENT_CSS;
    document.head.appendChild(styleTag);

    return () => {
      styleTag.remove();
    };
  }, []);

  return null;
}

// Expo Router only provides insets on native. Start with zero insets so static HTML renders content.
const WEB_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 0, height: 0 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

function WebSafeAreaProvider({ children }: React.PropsWithChildren) {
  return Platform.OS === 'web'
    ? <SafeAreaProvider initialMetrics={WEB_SAFE_AREA_METRICS}>{children}</SafeAreaProvider>
    : children;
}

function QueryFocusBridge() {
  useEffect(() => {
    if (Platform.OS === 'web') {
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      focusManager.setFocused(status === 'active');
    });

    return () => {
      subscription.remove();
    };
  }, []);

  return null;
}

const ROUTES_WITHOUT_ACCOUNT_REDIRECT = ['account-link', 'auth', 'legal', 'account-privacy', 'community-safety'];

function OnboardingRouteSync() {
  const { currentUserProfile, hasCompletedOnboarding, isAuthenticated, isLoading, passwordRecovery } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const rootSegment = segments[0] || '';
  const needsOnboarding = !passwordRecovery && !isLoading && isAuthenticated && !hasCompletedOnboarding;
  // New logins first get the chance to continue a pre-Supabase account with the same e-mail.
  const legacy = useLegacyAccountOffer({ active: needsOnboarding && !!currentUserProfile });

  useEffect(() => {
    if (!needsOnboarding || !legacy.isResolved || ROUTES_WITHOUT_ACCOUNT_REDIRECT.includes(rootSegment)) {
      return;
    }
    if (legacy.offer && !legacy.dismissed) {
      router.replace('/account-link' as never);
      return;
    }
    if (rootSegment === 'onboarding' || rootSegment === 'login') return;
    // A round planned as a guest is saved there first; it leads on to the onboarding.
    if (rootSegment === 'tours' && (segments as string[])[1] === 'automatic') return;

    router.replace('/onboarding' as never);
  }, [legacy.dismissed, legacy.isResolved, legacy.offer, needsOnboarding, rootSegment, router, segments]);

  return null;
}

function AppAnnouncementSession() {
  const { isAuthenticated } = useAuth();
  // The auth provider clears React Query when the session changes.
  const key = isAuthenticated ? 'signed-in' : 'guest';
  return (
    <>
      <AppAnnouncementHost key={`announcement-${key}`} />
      {/* Rendered last so a required update stays above every other dialog. */}
      <AppUpdatePromptHost key={`update-${key}`} />
    </>
  );
}

/** The launch screen is always light, see launch-screen.tsx. */
function isBelowLaunchScreen({ name, params }: { name: string; params?: object }) {
  return name === 'index' || (name === 'onboarding' && (params as { intro?: string } | undefined)?.intro === '1');
}

/**
 * From iOS 26 on, a swipe anywhere on the screen goes back, even one that starts on a button of the map.
 * Screens with a map only go back from the left edge. `fullScreenGestureEnabled: false` would end that swipe too.
 */
const MAP_SCREEN_OPTIONS = { gestureResponseDistance: { end: 30 } };

export default function RootLayout() {
  const theme = useChosenTheme();
  const colorScheme = theme.scheme;
  const statusBarStyle = colorScheme === 'dark' ? 'light' : 'dark';
  const reduced = useReduceMotion();
  const previousScheme = React.useRef(colorScheme);
  React.useLayoutEffect(() => {
    if (Platform.OS !== 'web' || previousScheme.current === colorScheme) return;
    previousScheme.current = colorScheme;
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { transition: none !important }';
    document.head.appendChild(style);
    // Commit the new palette before restoring transitions.
    void document.documentElement.offsetWidth;
    style.remove();
  }, [colorScheme]);

  return (
    <ControlGlassProvider>
    <ThemeContext.Provider value={theme}>
    <WebSafeAreaProvider>
    <MotionPreference.Provider value={reduced}>
    <PersistQueryClientProvider client={queryClient} persistOptions={queryPersistOptions}>
      <ConnectivityProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <AuthProvider>
            <NativeOfflineVisitsProvider>
              <NativeOfflineNotesProvider>
                <HikingGroupProvider>
                  <OfflineVisitStatus>
                    <BookletChoiceProvider>
                    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
                      {/* iOS asks the native screen, not <StatusBar>, and would follow the system design.
                          The first screen must not slide in below the closing launch picture. */}
                      <Stack screenOptions={({ route }) => ({
                        headerShown: false,
                        animation: isColdStart() ? 'none' : 'default',
                        ...(Platform.OS === 'ios' ? { statusBarStyle: isBelowLaunchScreen(route) ? 'dark' : statusBarStyle } : {}),
                      })}>
                        <Stack.Screen name="index" />
                        <Stack.Screen name="onboarding" />
                        <Stack.Screen name="account-link" />
                        <Stack.Screen name="login" />
                        <Stack.Screen name="(tabs)" options={({ route }) => getFocusedRouteNameFromRoute(route) === 'map' ? MAP_SCREEN_OPTIONS : {}} />
                        <Stack.Screen name="profile/edit" />
                        <Stack.Screen name="profile/[userId]" />
                        <Stack.Screen name="profile/timeline/[userId]" />
                        <Stack.Screen name="profile/booklets/[id]" />
                        <Stack.Screen name="assistant" />
                        <Stack.Screen name="tours/automatic" options={MAP_SCREEN_OPTIONS} />
                        <Stack.Screen name="tours/proposal" options={MAP_SCREEN_OPTIONS} />
                        <Stack.Screen name="tours/[id]/index" options={MAP_SCREEN_OPTIONS} />
                        <Stack.Screen name="tours/[id]/edit" />
                        <Stack.Screen name="stamps/[id]" />
                        <Stack.Screen name="booklets/index" />
                        <Stack.Screen name="booklets/[id]" options={MAP_SCREEN_OPTIONS} />
                        <Stack.Screen name="parking/[id]" />
                        <Stack.Screen name="admin/index" />
                        <Stack.Screen name="admin/announcements" />
                        <Stack.Screen name="admin/update-prompts" />
                        <Stack.Screen name="admin/stamps/index" />
                        <Stack.Screen name="admin/stamps/[id]" options={MAP_SCREEN_OPTIONS} />
                        <Stack.Screen name="admin/parking/index" />
                        <Stack.Screen name="admin/parking/[id]" options={MAP_SCREEN_OPTIONS} />
                      </Stack>
                      <StatusBar style={statusBarStyle} />
                    </ThemeProvider>
                    </BookletChoiceProvider>
                    <WebDocumentBehavior />
                    <PreviewDiagnosticsBridge />
                    <QueryFocusBridge />
                    <CoreOfflineSyncBridge />
                    {Platform.OS === 'web' ? null : <StampImageDownloadBridge />}
                    <OnboardingRouteSync />
                    <MapResumeTracker />
                  </OfflineVisitStatus>
                </HikingGroupProvider>
              </NativeOfflineNotesProvider>
            </NativeOfflineVisitsProvider>
            <LaunchScreenHost />
            <StampingSuccessHost />
            <AppAnnouncementSession />
          </AuthProvider>
        </GestureHandlerRootView>
      </ConnectivityProvider>
    </PersistQueryClientProvider>
    </MotionPreference.Provider>
    </WebSafeAreaProvider>
    </ThemeContext.Provider>
    </ControlGlassProvider>
  );
}
