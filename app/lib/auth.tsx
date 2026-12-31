import { INVALID_CREDENTIALS } from './login-error';
import { useIsRestoring } from '@tanstack/react-query';
import type { Provider, Session } from '@supabase/supabase-js';
import * as AuthSession from 'expo-auth-session';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { privateStorage } from '@/lib/private-storage';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { hasAdminRole } from '@/lib/admin-access';
import { APPLE_PROVIDER, signInWithApple, supportsNativeAppleSignIn } from '@/lib/apple-auth';
import { fetchCurrentUserProfile, updateCurrentUserOnboardingCompleted, type CurrentUserProfileData } from '@/lib/api';
import { clearBasicAuthSession, loadBasicAuthSession, saveBasicAuthSession } from '@/lib/basic-auth-session';
import { appConfig, getMissingConfig } from '@/lib/config';
import { useConnectivity } from '@/lib/connectivity';
import {
  bindVerifiedAuthScope,
  clearVerifiedAuthScopes,
  getAuthScopeKey,
  getODataEtagInvalidationSeq,
  isPersistableEtagScope,
} from '@/lib/odata-etag-cache';
import { clearPersistedQueryCache } from '@/lib/query-persistence';
import { queryClient } from '@/lib/query-client';
import { isStaticWebsite, openLiveAppLogin } from '@/lib/static-website';
import { isAuthCallback, isUnconfirmedDomain, nativeRedirects } from '@/lib/auth-redirect';
import { authStorage, clearLegacyAuthStorage } from '@/lib/auth-storage';
import { requestGoogleCredential } from '@/lib/google-sign-in';
import { clearOfflineCaches } from '@/lib/offline-cache-registry';
import { usePendingProfile, type PendingProfile } from '@/lib/pending-profile';
import { migrateOfflineQueues } from '@/lib/offline-owner-migration';
import { clearOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { clearGuestTourSuggestions } from '@/lib/guest-tour-suggestions';
import { exchangeAuthCode, getSupabase, supabaseStorageKey } from '@/lib/supabase';
if (typeof WebBrowser.maybeCompleteAuthSession === 'function') WebBrowser.maybeCompleteAuthSession();
const SCOPE_PROFILE_WAIT_MS = 5_000;
const CONFIRMATION_COOLDOWN_MS = 90_000;
/** Supabase renews a token that expires within this time before it hands out the session. */
const TOKEN_RENEWAL_MARGIN_S = 90;
const START_RETRY_MS = 15_000;
function emailRequestError(code: string | undefined, fallback: string) {
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return 'Zu viele Anfragen. Bitte warte einen Moment und versuche es dann noch einmal.';
  }
  if (code === 'weak_password') return 'Das Passwort ist zu schwach. Bitte wähle ein längeres oder komplexeres Passwort.';
  return fallback;
}
type SessionMode = 'online' | 'offline_grace';
type LogoutOptions = { discardOfflineData?: boolean };
export type AuthContextValue = {
  accessToken: string | null;
  idToken: string | null;
  refreshToken: string | null;
  issuedAt: number | null;
  expiresIn: number | null;
  sessionMode: SessionMode;
  isOffline: boolean;
  canPerformWrites: boolean;
  currentUserProfile: CurrentUserProfileData | null;
  hasCompletedOnboarding: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** Set while the app cannot start because it could not load the account yet. */
  retryStart?: (() => void) | null;
  authError: string | null;
  configError: string | null;
  login: (username?: string, password?: string) => Promise<void>;
  signup: (email?: string, password?: string) => Promise<void>;
  pendingConfirmation?: { email: string; resendAt: number } | null;
  resendConfirmation?: () => Promise<void>;
  resetPassword?: (email: string) => Promise<void>;
  updatePassword?: (password: string) => Promise<void>;
  loginWithProvider?: (provider: string) => Promise<void>;
  clearAuthFeedback?: () => void;
  authNotice?: string | null;
  passwordRecovery?: boolean;
  completeWebRedirectAuth: () => Promise<boolean>;
  getValidAccessToken: () => Promise<string | null>;
  completeOnboarding: () => Promise<void>;
  /**
   * Keeps unsent visits, notes and profile changes on this device for the next sign-in with the
   * same account. Only pass `discardOfflineData` when the person deliberately signs out.
   */
  logout: (options?: LogoutOptions) => Promise<void>;
  logoutEverywhere: () => Promise<void>;
  resetApp: () => Promise<void>;
  preloadCurrentUserProfile: () => Promise<CurrentUserProfileData | null>;
  setCurrentUserProfile: (profile: CurrentUserProfileData | null, savedPicture?: boolean) => void;
  /** Profile changes made without a connection, see usePendingProfile. */
  pendingProfile?: PendingProfile | null;
  saveProfileForLater?: (changes: PendingProfile) => Promise<void>;
  sendPendingProfile?: () => Promise<void>;
};

const PROFILE_STALE_TIME = 15 * 60 * 1000;
const CACHE_OWNER_KEY = 'hwb-supabase-cache-owner';

function profileKey(id: string) {
  return `hwb-supabase-profile-${appConfig.supabaseUrl.replace(/[^a-zA-Z0-9.-]/g, '-')}-${id}`;
}

function storeProfile(id: string, profile: CurrentUserProfileData, fetchedAt = Date.now()) {
  return authStorage.setItem(profileKey(id), JSON.stringify({ profile, fetchedAt }));
}

async function discardOfflineQueues() {
  try {
    await clearOfflineCaches();
  } finally {
    const keys = await privateStorage.getAllKeys();
    await privateStorage.multiRemove(keys.filter(key => key.startsWith('hwb-offline-notes-v1:')
      || key.startsWith('hwb-offline-visits-v1:') || key.startsWith('hwb-pending-profile-v1:')));
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children }: React.PropsWithChildren) {
  if (isStaticWebsite) return <StaticWebsiteAuthProvider>{children}</StaticWebsiteAuthProvider>;
  return appConfig.authMode === 'basic'
    ? <BasicAuthProvider><PendingProfileProvider>{children}</PendingProfileProvider></BasicAuthProvider>
    : <SsoAuthProvider><PendingProfileProvider>{children}</PendingProfileProvider></SsoAuthProvider>;
}

function PendingProfileProvider({ children }: React.PropsWithChildren) {
  return <AuthContext.Provider value={usePendingProfile(useAuth())}>{children}</AuthContext.Provider>;
}

function StaticWebsiteAuthProvider({ children }: React.PropsWithChildren) {
  const login = async () => { openLiveAppLogin(); };
  const noop = async () => {};
  const value: AuthContextValue = {
    accessToken: null, idToken: null, refreshToken: null, issuedAt: null, expiresIn: null,
    sessionMode: 'online', isOffline: false, canPerformWrites: false,
    currentUserProfile: null, hasCompletedOnboarding: true,
    isAuthenticated: false, isLoading: false, authError: null, configError: null,
    login, signup: login, completeWebRedirectAuth: async () => false,
    getValidAccessToken: async () => null, completeOnboarding: noop,
    logout: noop, logoutEverywhere: noop, resetApp: noop,
    preloadCurrentUserProfile: async () => null, setCurrentUserProfile: () => {},
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function BasicAuthProvider({ children }: React.PropsWithChildren) {
  const isRestoringQueries = useIsRestoring();
  const { isOffline } = useConnectivity();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<CurrentUserProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const clearAuthFeedback = useCallback(() => setAuthError(null), []);
  const sessionRevision = useRef(0);
  useEffect(() => {
    if (isRestoringQueries) return;
    let active = true;
    async function restoreSession() {
      try {
        const session = await loadBasicAuthSession();
        await migrateOfflineQueues(null, null).catch(() => undefined);
        if (active && sessionRevision.current === 0 && session) {
          setAccessToken(session.token);
          setCurrentUserProfile(session.profile);
        }
      } catch {
        if (active && sessionRevision.current === 0) setAuthError('Gespeicherte Anmeldung konnte nicht geladen werden. Bitte erneut anmelden.');
      } finally {
        if (active && sessionRevision.current === 0) setIsLoading(false);
      }
    }
    void restoreSession();
    return () => { active = false; };
  }, [isRestoringQueries]);
  const profileIdRef = useRef<string | null>(null);
  const pendingMigrationFrom = useRef<string | null>(null);
  profileIdRef.current = currentUserProfile?.id ?? null;
  const updateCurrentUserProfileState = useCallback((profile: CurrentUserProfileData | null) => {
    setCurrentUserProfile((currentProfile) =>
      profile && currentProfile?.id === profile.id && typeof profile.onboardingCompleted !== 'boolean'
        ? { ...profile, onboardingCompleted: currentProfile.onboardingCompleted }
        : profile
    );
  }, []);
  useEffect(() => {
    if (!accessToken || !currentUserProfile) return;
    const revision = sessionRevision.current;
    // Editors update the in-memory profile directly. Keep the secure restart
    // snapshot in sync; serialized session writes keep logout's deletion last.
    void saveBasicAuthSession({ token: accessToken, profile: currentUserProfile }).catch(() => {
      if (revision === sessionRevision.current) {
        setAuthError('Profiländerungen konnten nicht auf diesem Gerät gespeichert werden.');
      }
    });
  }, [accessToken, currentUserProfile]);
  const preloadCurrentUserProfile = useCallback(async () => {
    if (!accessToken) return null;
    const revision = sessionRevision.current;
    const profile = await fetchCurrentUserProfile(accessToken);
    if (revision !== sessionRevision.current) return null;
    // Keep the previous ID persisted until pending offline queues have moved, so a retry can find them.
    const from = pendingMigrationFrom.current ?? profileIdRef.current;
    const migrated = await migrateOfflineQueues(from, profile.id).then(() => true, () => false);
    // Remember a failed source for later reloads in this session.
    pendingMigrationFrom.current = migrated ? null : from;
    if (migrated) await saveBasicAuthSession({ token: accessToken, profile });
    if (revision !== sessionRevision.current) return null;
    setCurrentUserProfile(profile);
    return profile;
  }, [accessToken]);
  const logout = useCallback(async ({ discardOfflineData = false }: LogoutOptions = {}) => {
    sessionRevision.current += 1;
    setIsLoading(false);
    setAccessToken(null);
    setCurrentUserProfile(null);
    setAuthError(null);
    queryClient.clear();
    await clearBasicAuthSession();
    await clearOnboardingPlanDraft().catch(() => {});
    await clearGuestTourSuggestions().catch(() => {});
    if (discardOfflineData) await discardOfflineQueues();
    await clearPersistedQueryCache();
  }, []);
  const login = useCallback(async (username = '', password = '') => {
    const revision = ++sessionRevision.current;
    setIsLoading(true);
    setAuthError(null);
    try {
      const token = btoa(`${username}:${password}`);
      const profile = await fetchCurrentUserProfile(token);
      if (revision !== sessionRevision.current) return;
      queryClient.clear();
      await clearPersistedQueryCache();
      if (revision !== sessionRevision.current) return;
      await saveBasicAuthSession({ token, profile });
      if (revision !== sessionRevision.current) return;
      // Queues survive a forced sign-out: never move them to the next account.
      pendingMigrationFrom.current = null;
      setCurrentUserProfile(profile);
      setAccessToken(token);
    } catch (error) {
      if (revision !== sessionRevision.current) return;
      setAuthError(error instanceof Error && error.name === 'UnauthorizedError'
        ? INVALID_CREDENTIALS : 'Anmeldung fehlgeschlagen. Bitte Backend und Zugangsdaten prüfen.');
    } finally {
      if (revision === sessionRevision.current) setIsLoading(false);
    }
  }, []);
  const completeOnboarding = useCallback(async () => {
    if (!accessToken) return;
    await updateCurrentUserOnboardingCompleted(accessToken, true);
    await preloadCurrentUserProfile();
  }, [accessToken, preloadCurrentUserProfile]);
  const signup = useCallback(async () => {
    setAuthError('Lokale Testkonten werden im CAP-Profil konfiguriert.');
  }, []);
  const completeWebRedirectAuth = useCallback(async () => false, []);
  const getValidAccessToken = useCallback(async () => accessToken, [accessToken]);
  const value: AuthContextValue = {
    accessToken, idToken: null, refreshToken: null, issuedAt: null, expiresIn: null,
    sessionMode: 'online', isOffline, canPerformWrites: !!accessToken && !isOffline,
    currentUserProfile, hasCompletedOnboarding: currentUserProfile?.onboardingCompleted ?? false,
    isAuthenticated: !!accessToken, isLoading, clearAuthFeedback, authError, configError: null,
    login, signup, completeWebRedirectAuth, getValidAccessToken,
    completeOnboarding, logout,
    logoutEverywhere: () => logout({ discardOfflineData: true }), resetApp: () => logout({ discardOfflineData: true }),
    preloadCurrentUserProfile, setCurrentUserProfile: updateCurrentUserProfileState,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function SsoAuthProvider({ children }: React.PropsWithChildren) {
  const isRestoringQueries = useIsRestoring();
  const { isOffline } = useConnectivity();
  const [session, setSession] = useState<Session | null>(null);
  const [currentUserProfile, setProfile] = useState<CurrentUserProfileData | null>(null);
  const [isLoading, setLoading] = useState(true);
  const live = useRef<Session | null>(null);
  const liveProfile = useRef<CurrentUserProfileData | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [startAttempt, setStartAttempt] = useState(0);
  // Without any profile the app cannot tell a new account from an existing one, so the start waits for it.
  const started = useRef(false);
  const signingIn = useRef(false);
  const finishStart = useCallback(() => {
    started.current = true;
    signingIn.current = false;
    setStartFailed(false);
    setLoading(false);
  }, []);
  const finishLoading = useCallback(() => {
    if (!started.current && live.current && !liveProfile.current) setStartFailed(true);
    else finishStart();
  }, [finishStart]);
  const retryStart = useCallback(() => { setStartFailed(false); setStartAttempt(attempt => attempt + 1); }, []);
  useEffect(() => {
    if (!startFailed) return;
    const timer = setTimeout(retryStart, START_RETRY_MS);
    return () => clearTimeout(timer);
  }, [retryStart, startFailed]);
  const [busy, setBusy] = useState(false);
  const actionPending = useRef(false);
  const [authError, setError] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<AuthContextValue['pendingConfirmation']>(null);
  const [authNotice, setNotice] = useState<string | null>(null);
  const clearAuthFeedback = useCallback(() => {
    setError(null);
    setNotice(null);
    setPendingConfirmation(null);
  }, []);
  const [passwordRecovery, setRecovery] = useState(false);
  // Source ID of an offline-queue migration that failed; retried on the next profile load.
  const pendingMigrationFrom = useRef<string | null>(null);
  const offline = useRef(isOffline); offline.current = isOffline;
  const signedOut = useRef(false);
  const appleSignIn = useRef(false);
  const exchanges = useRef(new Map<string, Promise<boolean>>());
  const profileRequests = useRef(
    new Map<string, { startedSeq: number; promise: Promise<CurrentUserProfileData> }>()
  );
  const revision = useRef(0);
  // Counts deliberate reloads, so that a request started before one cannot restore older data.
  const profileReloads = useRef(0);
  const missing = getMissingConfig();
  const configError = missing.length ? `Anmeldung konfigurieren: ${missing.join(', ')}` : null;
  const native = Platform.OS === 'web' ? null
    : nativeRedirects(AuthSession.makeRedirectUri({ scheme: 'harzerwanderbuddyapp', path: 'auth/callback' }), appConfig.backendUrl);
  const schemeUri = native?.scheme;
  const redirectUri = native?.email
    ?? `${typeof window !== 'undefined' ? window.location.origin : ''}${Constants.expoConfig?.experiments?.baseUrl || ''}/auth/callback`;
  const clearCaches = useCallback(async () => {
    clearVerifiedAuthScopes();
    try {
      await queryClient.cancelQueries();
    } finally {
      queryClient.clear();
      await clearPersistedQueryCache();
    }
  }, []);
  const bindSessionEtagScope = useCallback((
    accessToken: string | null | undefined,
    profile: CurrentUserProfileData | null,
    expectedInvalidationSeq: number
  ) => {
    if (!accessToken || !profile?.id) return;
    bindVerifiedAuthScope(accessToken, {
      profileId: profile.id,
      roles: profile.roles,
    }, expectedInvalidationSeq);
  }, []);
  const fetchVerifiedProfile = useCallback(async (accessToken: string) => {
    const currentSeq = getODataEtagInvalidationSeq();
    const existing = profileRequests.current.get(accessToken);
    if (existing && existing.startedSeq === currentSeq) {
      return { profile: await existing.promise, bindingSeq: existing.startedSeq };
    }
    const entry = {
      startedSeq: currentSeq,
      promise: fetchCurrentUserProfile(accessToken),
    };
    entry.promise.finally(() => {
      if (profileRequests.current.get(accessToken) === entry) {
        profileRequests.current.delete(accessToken);
      }
    }).catch(() => undefined);
    profileRequests.current.set(accessToken, entry);
    return { profile: await entry.promise, bindingSeq: entry.startedSeq };
  }, []);
  /** Signing in is a start as well: a weak signal must not send an existing account to the onboarding. */
  const beginSignIn = useCallback((next: Session) => {
    if (signedOut.current || !started.current || live.current?.user.id === next.user.id) return;
    started.current = false;
    signingIn.current = true;
  }, []);
  const applySession = useCallback(async (next: Session | null, { tokenRefresh = false, stored = false } = {}) => {
    if (next && signedOut.current) return;
    const turn = ++revision.current;
    if (next && !stored) beginSignIn(next);
    const owner = next ? `${appConfig.supabaseUrl}|${next.user.id}` : '';
    const previous = await authStorage.getItem(CACHE_OWNER_KEY);
    if (turn !== revision.current) return;
    if (previous !== owner) {
      live.current = null;
      liveProfile.current = null;
      // Queues survive a forced sign-out: never move them to the next account.
      pendingMigrationFrom.current = null;
      setSession(null);
      setProfile(null);
      await clearCaches();
      if (turn !== revision.current) return;
      await authStorage.setItem(CACHE_OWNER_KEY, owner);
    }
    if (turn !== revision.current) return;
    if (!next) {
      live.current = null;
      liveProfile.current = null;
      clearVerifiedAuthScopes();
      setSession(null);
      setProfile(null);
      finishStart();
      return;
    }
    const storedProfile = await authStorage.getItem(profileKey(next.user.id));
    if (turn !== revision.current) return;
    // Older versions stored the profile directly, without a freshness timestamp.
    const snapshot = storedProfile ? JSON.parse(storedProfile) : null;
    const cached: CurrentUserProfileData | null = snapshot?.profile ?? snapshot;
    // Resume an interrupted offline-queue migration before any queue for this profile opens.
    await migrateOfflineQueues(null, null).catch(() => undefined);
    if (turn !== revision.current) return;
    // On sign-in, confirm an incomplete cached profile before routing. A token
    // refresh for an already loaded account can keep using its cached status.
    const continuing = tokenRefresh && live.current?.user.id === next.user.id && !!liveProfile.current;
    const canUseCache = cached && (continuing || cached.onboardingCompleted === true);
    // A session read from this device opens the app at once, but never decides anything the server has to
    // confirm: its token may have expired, and the caller checks it right afterwards.
    // Losing the connection right after signing in keeps waiting for the account, too.
    const openOffline = offline.current && !signingIn.current;
    if (openOffline || canUseCache) finishStart();
    else if (!stored || signingIn.current) setLoading(true);
    live.current = next;
    // At the start, an unfinished profile from this device has to be confirmed before it opens the onboarding.
    liveProfile.current = !started.current && !openOffline && !canUseCache ? null : cached;
    setSession(next);
    setProfile(cached);
    if (offline.current) finishLoading();
    if (stored || offline.current || (canUseCache && Number.isFinite(snapshot.fetchedAt) && Date.now() - snapshot.fetchedAt < PROFILE_STALE_TIME)) return;
    const reloads = profileReloads.current;
    try {
      const { profile, bindingSeq } = await fetchVerifiedProfile(next.access_token);
      if (turn !== revision.current || live.current?.user.id !== next.user.id || reloads !== profileReloads.current) return;
      // A takeover on another device changed the internal ID of this login.
      // Keep the previous ID persisted until pending offline queues have moved, so a retry can find them.
      const from = pendingMigrationFrom.current ?? cached?.id ?? null;
      const migrated = await migrateOfflineQueues(from, profile.id).then(() => true, () => false);
      pendingMigrationFrom.current = migrated ? null : from;
      if (reloads !== profileReloads.current) return;
      if (migrated) await storeProfile(next.user.id, profile);
      if (reloads !== profileReloads.current && live.current?.user.id === next.user.id) {
        // Reloaded while storing: put the newer profile back.
        if (liveProfile.current) await storeProfile(next.user.id, liveProfile.current);
        return;
      }
      if (turn !== revision.current || live.current?.user.id !== next.user.id) {
        if (!live.current || live.current.user.id !== next.user.id) {
          void authStorage.removeItem(profileKey(next.user.id)).catch(() => undefined);
        }
        return;
      }
      bindSessionEtagScope(next.access_token, profile, bindingSeq);
      liveProfile.current = profile;
      setProfile(profile);
    } catch (error) {
      if (turn === revision.current && error instanceof Error && error.name === 'UnauthorizedError') {
        live.current = null; liveProfile.current = null; setSession(null); setProfile(null); await clearCaches();
        await authStorage.removeItem(profileKey(next.user.id));
        await getSupabase().auth.signOut({ scope: 'local' });
      }
    } finally { if (turn === revision.current) finishLoading(); }
  }, [beginSignIn, bindSessionEtagScope, clearCaches, fetchVerifiedProfile, finishLoading, finishStart]);
  const run = useCallback(async (action: () => Promise<void>) => {
    if (actionPending.current) return;
    actionPending.current = true; setBusy(true); setError(null); setNotice(null);
    try { await action(); } catch { setError('Anmeldung fehlgeschlagen. Bitte Verbindung und Eingaben prüfen und erneut versuchen.'); }
    finally { actionPending.current = false; setBusy(false); }
  }, []);
  const callback = useCallback(async (url: string) => {
    try {
      const target = new URL(url);
      if (!isAuthCallback(target, schemeUri ? [redirectUri, schemeUri] : [redirectUri])) return false;
      if (target.searchParams.has('error')) { setError('Anmeldung wurde abgebrochen oder der Link ist abgelaufen.'); return false; }
      const code = target.searchParams.get('code');
      if (!code) return false;
      const existing = exchanges.current.get(code);
      if (existing) return await existing;
      const exchange = (async () => {
      signedOut.current = false;
      const { data, error } = await exchangeAuthCode(code);
      if (Platform.OS === 'web') window.history.replaceState({}, '', target.pathname);
      if (error) { setError('Der Anmeldelink ist abgelaufen oder gehört zu einem anderen Gerät. Bitte neu anfordern.'); return false; }
      // A foreign link may have left an error before the right one arrived.
      setError(null);
      await applySession(data.session); return true;
      })();
      exchanges.current.set(code, exchange);
      return await exchange;
    } catch { setError('Anmeldelink konnte nicht verarbeitet werden. Bitte erneut anfordern.'); return false; }
  }, [redirectUri, schemeUri, applySession]);
  useEffect(() => {
    if (isRestoringQueries) return;
    if (configError) { void clearCaches(); finishStart(); return; }
    let active = true;
    setStartFailed(false);
    const failRestore = () => {
      if (active) { setError('Sitzung konnte nicht geladen werden.'); finishStart(); }
    };

    const readStoredSession = async () => {
      const raw = await authStorage.getItem(supabaseStorageKey);
      const stored = raw ? JSON.parse(raw) as Session : null;
      return stored?.user?.id && stored.access_token && stored.refresh_token ? stored : null;
    };

    if (isOffline) {
      // Initializing the SDK can refresh an expired token. Use local storage until
      // reachability is confirmed, then let Supabase revalidate the session.
      void readStoredSession().then(stored => active ? applySession(stored, { stored: true }) : undefined).catch(failRestore);
      return () => { active = false; };
    }

    const supabase = getSupabase();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return;
      // Recorded at once: the connection can drop before the session is applied.
      if (next) beginSignIn(next);
      if (appleSignIn.current) return;
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      // Leave the SDK's auth lock before making async auth calls.
      setTimeout(() => { if (active) void applySession(next, { tokenRefresh: event === 'TOKEN_REFRESHED' }).catch(failRestore); }, 0);
    });
    // Apply the initial session only once. Subsequent events cover sign-ins and refreshes.
    const restore = async () => {
      let turn = revision.current;
      // Android reports a weak signal as online, and renewing an expired token can then take half a minute.
      // Open the app with the stored session first and let Supabase confirm it in the background.
      if (!live.current) {
        const stored = await readStoredSession().catch(() => null);
        if (!active) return;
        // A token that is still valid is confirmed without a request.
        if (stored && revision.current === turn && (stored.expires_at || 0) < Date.now() / 1000 + TOKEN_RENEWAL_MARGIN_S) {
          const applied = applySession(stored, { stored: true });
          turn = revision.current;
          await applied;
        }
      }
      const { data, error } = await supabase.auth.getSession();
      if (!active || revision.current !== turn) return;
      if (!error) await applySession(data.session);
      // Only the connection failed: a rejected session is removed without an error. Auto refresh tries again.
      else if (live.current) finishLoading();
      else failRestore();
    };
    void restore().catch(failRestore);
    const refresh = (state: string | null | undefined) => {
      if (state === 'active' && !offline.current) void supabase.auth.startAutoRefresh();
      else void supabase.auth.stopAutoRefresh();
    };
    refresh(AppState.currentState);
    const appState = AppState.addEventListener('change', refresh);
    return () => {
      active = false;
      subscription.unsubscribe();
      appState.remove();
      void supabase.auth.stopAutoRefresh();
    };
  }, [isRestoringQueries, isOffline, configError, applySession, beginSignIn, clearCaches, finishLoading, finishStart, startAttempt]);
  useEffect(() => {
    void clearLegacyAuthStorage().catch(() => setError('Alte Anmeldung konnte nicht entfernt werden.'));
    const links = Linking.addEventListener('url', ({ url }) => { void callback(url); });
    if (Platform.OS !== 'web') void Linking.getInitialURL().then(url => { if (url) void callback(url); }).catch(() => setError('Anmeldelink konnte nicht gelesen werden.'));
    return () => links.remove();
  }, [callback]);
  const resolveValidAccessToken = useCallback(async (expectedTurn?: number, expectedOwner?: string) => {
    if (isOffline || !live.current) return null;
    const owner = expectedOwner ?? live.current.user.id;
    const turn = expectedTurn ?? revision.current;
    if (turn !== revision.current || live.current.user.id !== owner) return null;
    const { data, error } = await getSupabase().auth.getSession();
    if (turn !== revision.current || live.current?.user.id !== owner || data.session?.user.id !== owner) return null;
    if (error || !data.session || (data.session.expires_at || 0) <= Date.now() / 1000) return null;
    return data.session.access_token;
  }, [isOffline]);
  const getValidAccessToken = useCallback(async () => {
    if (isOffline || !live.current) return null;
    const owner = live.current.user.id;
    const turn = revision.current;
    const token = await resolveValidAccessToken(turn, owner);
    if (!token) return null;
    if (!isPersistableEtagScope(getAuthScopeKey(token))) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Only needed for caching. A profile request lost in a dead zone must not hold back
        // every later request, so stop sharing it and continue without the cache scope.
        const request = fetchVerifiedProfile(token);
        const shared = profileRequests.current.get(token);
        const { profile, bindingSeq } = await Promise.race([
          request,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              if (profileRequests.current.get(token) === shared) profileRequests.current.delete(token);
              reject(new Error('Profile request timed out'));
            }, SCOPE_PROFILE_WAIT_MS);
          }),
        ]);
        if (turn !== revision.current || live.current?.user.id !== owner) return null;
        bindSessionEtagScope(token, profile, bindingSeq);
      } catch {
        if (turn !== revision.current || live.current?.user.id !== owner) return null;
      } finally { clearTimeout(timer); }
    }
    if (turn !== revision.current || live.current?.user.id !== owner) return null;
    return token;
  }, [bindSessionEtagScope, fetchVerifiedProfile, isOffline, resolveValidAccessToken]);
  const preloadCurrentUserProfile = useCallback(async () => {
    const turn = revision.current;
    const ownerId = live.current?.user.id ?? null;
    if (!ownerId) return null;
    const token = await resolveValidAccessToken(turn, ownerId);
    if (!token || turn !== revision.current || live.current?.user.id !== ownerId) return null;
    // Called after changes on the server: never join a request that started before them.
    profileRequests.current.delete(token);
    const { profile, bindingSeq } = await fetchVerifiedProfile(token);
    if (turn !== revision.current || live.current?.user.id !== ownerId) return null;
    profileReloads.current += 1;
    const from = pendingMigrationFrom.current ?? liveProfile.current?.id ?? null;
    const migrated = await migrateOfflineQueues(from, profile.id).then(() => true, () => false);
    pendingMigrationFrom.current = migrated ? null : from;
    if (migrated) await storeProfile(ownerId, profile);
    if (turn !== revision.current || live.current?.user.id !== ownerId) {
      if (!live.current || live.current.user.id !== ownerId) {
        void authStorage.removeItem(profileKey(ownerId)).catch(() => undefined);
      }
      return null;
    }
    bindSessionEtagScope(token, profile, bindingSeq);
    liveProfile.current = profile;
    setProfile(profile);
    return profile;
  }, [bindSessionEtagScope, fetchVerifiedProfile, resolveValidAccessToken]);
  const logout = useCallback(async ({ discardOfflineData = false }: LogoutOptions = {}) => {
    const old = live.current;
    signedOut.current = true;
    live.current = null; liveProfile.current = null; ++revision.current; finishStart(); setSession(null); setProfile(null); setRecovery(false);
    const revokeSession = async () => {
      try {
        // Signing out waits for a running renewal. Without the stored session its result is discarded, and
        // closing the app meanwhile cannot bring the account back.
        if (old && (old.expires_at || 0) <= Date.now() / 1000) await authStorage.removeItem(supabaseStorageKey);
        if (!offline.current) {
          const { error } = await getSupabase().auth.signOut({ scope: 'local' });
          if (error) setError('Abmeldung beim Anmeldedienst fehlgeschlagen. Bitte erneut versuchen.');
        }
      } finally {
        // Someone may already have signed in again.
        if (signedOut.current) await authStorage.removeItem(supabaseStorageKey);
      }
    };
    const results = await Promise.allSettled([
      revokeSession(), clearCaches(), clearOnboardingPlanDraft(), clearGuestTourSuggestions(),
      old && authStorage.removeItem(profileKey(old.user.id)), discardOfflineData && discardOfflineQueues(),
    ]);
    if (results.some(result => result.status === 'rejected')) {
      setError('Abmeldung unvollständig. Bitte erneut versuchen.');
    }
  }, [clearCaches]);
  const value: AuthContextValue = {
    accessToken: session?.access_token ?? null, idToken: null, refreshToken: session?.refresh_token ?? null,
    issuedAt: null, expiresIn: session?.expires_in ?? null, sessionMode: isOffline ? 'offline_grace' : 'online',
    isOffline, canPerformWrites: !!session && !isOffline && (session.expires_at || 0) > Date.now() / 1000,
    currentUserProfile, hasCompletedOnboarding: currentUserProfile?.onboardingCompleted ?? false,
    isAuthenticated: !!session, isLoading: isLoading || busy, retryStart: startFailed ? retryStart : null, clearAuthFeedback, authError, authNotice, configError, passwordRecovery,
    login: (email = '', password = '') => run(async () => {
      signedOut.current = false;
      const { error } = await getSupabase().auth.signInWithPassword({ email, password });
      if (error?.code === 'invalid_credentials') setError(INVALID_CREDENTIALS);
      else if (error?.code === 'email_not_confirmed') setError('Bitte bestätige zuerst deine E-Mail-Adresse. Schau auch im Spam-Ordner nach.');
      else if (error) throw error;
    }),
    signup: (email = '', password = '') => run(async () => {
      signedOut.current = false;
      const { data, error } = await getSupabase().auth.signUp({ email, password, options: { emailRedirectTo: redirectUri } });
      if (error) {
        setError(emailRequestError(error.code, 'Die Registrierung ist fehlgeschlagen. Bitte prüfe deine Verbindung und Eingaben und versuche es noch einmal.'));
        return;
      }
      // Supabase deliberately answers the same way for confirmed accounts, without sending an email.
      // Never tell the two cases apart here (e.g. via data.user.identities): that would reveal accounts.
      if (!data.session) setPendingConfirmation({ email, resendAt: Date.now() + CONFIRMATION_COOLDOWN_MS });
    }),
    pendingConfirmation,
    resendConfirmation: () => run(async () => {
      if (!pendingConfirmation || Date.now() < pendingConfirmation.resendAt) return;
      const { email } = pendingConfirmation;
      const { error } = await getSupabase().auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirectUri } });
      if (error) {
        setError(emailRequestError(error.code, 'Die E-Mail konnte nicht erneut angefordert werden. Bitte prüfe deine Verbindung oder versuche es später noch einmal.'));
        return;
      }
      const resendAt = Date.now() + CONFIRMATION_COOLDOWN_MS;
      setPendingConfirmation(current => current === pendingConfirmation ? { email, resendAt } : current);
      setNotice('Anfrage erhalten. Ist eine Bestätigung nötig, solltest du in Kürze eine E-Mail bekommen.');
    }),
    resetPassword: email => run(async () => {
      const { error } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: redirectUri });
      if (error) throw error; setNotice('Falls ein Konto existiert, erhältst du einen Link zum Zurücksetzen auf diesem Gerät.');
    }),
    updatePassword: password => run(async () => {
      const { error } = await getSupabase().auth.updateUser({ password }); if (error) throw error;
      setRecovery(false); setNotice('Passwort aktualisiert.');
    }),
    loginWithProvider: provider => run(async () => {
      if (!appConfig.supabaseOAuthProviders.includes(provider)) throw new Error('Provider disabled');
      if (provider === APPLE_PROVIDER) {
        // Apple nur nativ auf iOS: privates Relay und kein Browser-Client-Secret.
        if (!supportsNativeAppleSignIn()) throw new Error('Provider disabled');
        // Apple's name is stored right after the sign-in. Apply the session only then: the
        // first profile already has the name, and no second event interrupts the onboarding
        // while it adopts a guest's planned round.
        appleSignIn.current = true;
        const signedIn = await signInWithApple().finally(() => { appleSignIn.current = false; });
        if (!signedIn) return;
        signedOut.current = false;
        const { data, error } = await getSupabase().auth.getSession();
        if (error) throw error;
        await applySession(data.session);
        return;
      }
      if ((Platform.OS === 'android' || Platform.OS === 'ios') && provider === 'google') {
        const credential = await requestGoogleCredential();
        if (credential.status === 'cancelled') return;
        if (credential.status === 'success') {
          signedOut.current = false;
          const { error } = await getSupabase().auth.signInWithIdToken({
            provider, token: credential.token, nonce: credential.nonce,
          });
          if (error) throw error;
          return;
        }
      }
      const openBrowser = async (redirectTo: string) => {
        const { data, error } = await getSupabase().auth.signInWithOAuth({ provider: provider as Provider,
          options: { redirectTo, skipBrowserRedirect: Platform.OS !== 'web' } });
        if (error) throw error;
        return Platform.OS !== 'web' && data.url
          ? WebBrowser.openAuthSessionAsync(data.url, redirectTo, { preferUniversalLinks: true }) : null;
      };
      let result = await openBrowser(native?.browser ?? redirectUri);
      if (native && isUnconfirmedDomain(result)) result = await openBrowser(native.scheme);
      if (result?.type === 'success') await callback(result.url);
    }),
    completeWebRedirectAuth: () => Platform.OS === 'web' ? callback(window.location.href) : Promise.resolve(false),
    getValidAccessToken, preloadCurrentUserProfile,
    completeOnboarding: async () => { const token = await getValidAccessToken(); if (!token) throw new Error('Bitte anmelden.'); await updateCurrentUserOnboardingCompleted(token, true); await preloadCurrentUserProfile(); },
    setCurrentUserProfile: profile => {
      const merged = profile && profile.id === currentUserProfile?.id && typeof profile.onboardingCompleted !== 'boolean'
        ? { ...profile, onboardingCompleted: currentUserProfile.onboardingCompleted } : profile;
      setProfile(merged);
      if (live.current && merged) void storeProfile(live.current.user.id, merged)
        .catch(() => setError('Profil konnte nicht lokal gespeichert werden.'));
    }, logout,
    resetApp: async () => {
      const token = await getValidAccessToken();
      if (token) await updateCurrentUserOnboardingCompleted(token, false);
      await logout({ discardOfflineData: true });
    },
    logoutEverywhere: async () => { const { error } = await getSupabase().auth.signOut({ scope: 'global' }); if (error) { setError('Globale Abmeldung fehlgeschlagen.'); return; } await logout({ discardOfflineData: true }); },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}

export function useIdTokenClaims<T>() {
  const { currentUserProfile } = useAuth();
  return currentUserProfile ? { sub: currentUserProfile.id, name: currentUserProfile.name,
    picture: currentUserProfile.picture } as T : null;
}
export function useAdminAccess() {
  const { currentUserProfile, isAuthenticated, isLoading } = useAuth();
  const profileRoles = currentUserProfile?.roles ?? [];
  return { isAdmin: hasAdminRole(profileRoles), source: profileRoles.length ? 'profile' : 'none',
    isResolved: !isLoading && (!isAuthenticated || !!currentUserProfile), claimRoles: [], profileRoles } as const;
}
