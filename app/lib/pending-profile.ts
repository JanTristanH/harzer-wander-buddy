import { showMessage } from '@/lib/confirm-action';
import { privateStorage } from '@/lib/private-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  HttpStatusError,
  updateCurrentUserOnboardingCompleted,
  updateCurrentUserProfile,
  uploadProfileImage,
  type CurrentUserProfileData,
} from '@/lib/api';
import type { AuthContextValue } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { isStoredPhoto, storedPhotoToUpload } from '@/lib/image-upload';
import { registerOfflineCache } from '@/lib/offline-cache-registry';
import { isNetworkUnavailableError, NetworkUnavailableError } from '@/lib/offline-write';

/** What the onboarding collected without a connection. An empty picture means "no
 * picture", an own photo waits as a data URI until it can be uploaded. */
export type PendingProfile = { name?: string; picture?: string; onboardingCompleted?: true };

const RETRY_MS = 30_000;
const NOTHING: PendingProfile = {};
const keyPrefix = () => `hwb-pending-profile-v1:${encodeURIComponent(appConfig.backendUrl)}:`;
const keyOf = (owner: string) => keyPrefix() + encodeURIComponent(owner);
const isEmpty = (changes: PendingProfile) => Object.keys(changes).length === 0;

function parse(raw: string | null): PendingProfile {
  if (!raw) return NOTHING;
  try {
    const data = JSON.parse(raw);
    return {
      ...(typeof data?.name === 'string' && data.name ? { name: data.name } : {}),
      ...(typeof data?.picture === 'string' ? { picture: data.picture } : {}),
      ...(data?.onboardingCompleted === true ? { onboardingCompleted: true as const } : {}),
    };
  } catch {
    return NOTHING;
  }
}

/** The request never got an answer, in contrast to one the server refused. */
export function isConnectionError(error: unknown) {
  return isNetworkUnavailableError(error) ||
    (error instanceof TypeError && /network|fetch|load failed/i.test(error.message));
}

// The server will refuse the same value again, e.g. a name caught by the content filter.
const isRefused = (error: unknown) => error instanceof HttpStatusError &&
  error.status >= 400 && error.status < 500 && ![408, 425, 429].includes(error.status);

/**
 * Lets an account finish its onboarding without a connection: the profile changes are kept on
 * this device per account, shown right away and sent once the server is reachable again.
 */
export function usePendingProfile(auth: AuthContextValue): AuthContextValue {
  const profile = auth.currentUserProfile;
  const owner = auth.isAuthenticated ? profile?.id ?? null : null;
  const [stored, setStored] = useState<{ owner: string; changes: PendingProfile } | null>(null);
  const current = useRef(stored);
  const live = useRef({ auth, owner });
  live.current = { auth, owner };
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const sending = useRef<Promise<void> | null>(null);

  const serialize = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = writes.current.then(work);
    writes.current = next.catch(() => undefined);
    return next;
  }, []);
  const show = useCallback((next: typeof stored) => { current.current = next; setStored(next); }, []);
  const change = useCallback((account: string, update: (changes: PendingProfile) => PendingProfile) =>
    serialize(async () => {
      if (current.current?.owner !== account) return;
      const changes = update(current.current.changes);
      if (isEmpty(changes)) await privateStorage.removeItem(keyOf(account));
      else await privateStorage.setItem(keyOf(account), JSON.stringify(changes));
      // Signed out while storing: the queued cleanup removes the entry, so it must not reappear here.
      if (current.current?.owner === account && live.current.owner === account) show({ owner: account, changes });
    }), [serialize, show]);

  useEffect(() => {
    if (!owner) { show(null); return; }
    let active = true;
    void serialize(async () => {
      const raw = await privateStorage.getItem(keyOf(owner)).catch(() => null);
      if (active) show({ owner, changes: parse(raw) });
    });
    // Signing out deliberately removes what was not sent yet, like the other offline queues.
    registerOfflineCache({ clear: () => serialize(async () => {
      const keys = (await privateStorage.getAllKeys()).filter((key) => key.startsWith(keyPrefix()));
      await privateStorage.multiRemove(keys);
      show(null);
    }) });
    return () => { active = false; };
  }, [owner, serialize, show]);

  const ready = !owner || stored?.owner === owner;
  const changes = owner && stored?.owner === owner ? stored.changes : NOTHING;
  const hasPending = !isEmpty(changes);

  const transfer = useCallback(async () => {
    const account = current.current?.owner;
    if (!account) return;
    const isCurrent = () => live.current.owner === account && current.current?.owner === account;
    // Read right before each request: a newer save or a sign-out may have removed changes meanwhile.
    const waiting = () => isCurrent() ? current.current!.changes : NOTHING;
    try {
      const token = await live.current.auth.getValidAccessToken();
      if (!token) return;
      const { onboardingCompleted } = waiting();
      if (onboardingCompleted) await updateCurrentUserOnboardingCompleted(token, true, account);
      const sent: PendingProfile = onboardingCompleted ? { onboardingCompleted } : {};
      const refused: string[] = [];
      // One by one, so that a refused name does not take the figure with it.
      for (const field of ['name', 'picture'] as const) {
        let value = waiting()[field];
        if (value === undefined) continue;
        sent[field] = value;
        try {
          if (field === 'picture' && isStoredPhoto(value)) {
            const photo = value;
            const { url } = await uploadProfileImage(token, storedPhotoToUpload(photo));
            // From here on only the link is missing, so a retry does not upload the photo again.
            await change(account, (latest) => latest.picture === photo ? { ...latest, picture: url } : latest);
            // Signed out or replaced by another choice during the upload.
            if (waiting().picture !== url) continue;
            value = sent.picture = url;
          }
          await updateCurrentUserProfile(token, { [field]: value }, account);
        } catch (error) {
          if (!isRefused(error)) throw error;
          refused.push(field === 'name' ? `der Name „${value}“` : 'dein Profilbild');
        }
      }
      if (isEmpty(sent)) return;
      // Load the saved profile first, so that the old one never shows up in between.
      const saved = isCurrent() ? await live.current.auth.preloadCurrentUserProfile() : null;
      // An outdated answer would lead back into the finished onboarding.
      if (!saved || (onboardingCompleted && !saved.onboardingCompleted)) return;
      await change(account, (latest) => Object.fromEntries(Object.entries(latest)
        .filter(([key, value]) => sent[key as keyof PendingProfile] !== value)));
      if (refused.length && isCurrent()) {
        const what = refused.join(' und ');
        showMessage('Bitte Profil anpassen', `${what[0].toUpperCase()}${what.slice(1)} ${refused.length > 1 ? 'wurden' : 'wurde'} nicht angenommen. Bitte ändere das im Profil. Alles andere ist gespeichert.`);
      }
    } catch {
      // Everything stays on the device; the next attempt follows with the timer or connection.
    }
  }, [change]);
  // Callers share a running transfer, so whoever waits for it can save newer values afterwards.
  const send = useCallback(async () => {
    if (!current.current || isEmpty(current.current.changes) || live.current.auth.isOffline) return;
    sending.current ??= transfer().finally(() => { sending.current = null; });
    await sending.current;
  }, [transfer]);

  useEffect(() => {
    // After reconnecting the session is confirmed first; before that there is no valid token.
    if (!hasPending || auth.isOffline || auth.isLoading) return;
    void (sending.current ?? Promise.resolve()).then(send);
    const timer = setInterval(() => { void send(); }, RETRY_MS);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void send(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [auth.isLoading, auth.isOffline, hasPending, send]);

  const saveProfileForLater = useCallback(async (next: PendingProfile) => {
    // Bound to the account of the caller: a late failure must not store its changes for the next account.
    if (!owner || live.current.owner !== owner || current.current?.owner !== owner) throw new NetworkUnavailableError();
    await change(owner, (latest) => ({ ...latest, ...next }));
  }, [change, owner]);

  const currentUserProfile = useMemo<CurrentUserProfileData | null>(
    () => profile && hasPending ? { ...profile, ...changes } : profile, [changes, hasPending, profile]);

  return {
    ...auth,
    currentUserProfile,
    hasCompletedOnboarding: auth.hasCompletedOnboarding || !!changes.onboardingCompleted,
    // Finished here already: reconnecting must not cover the app while the server is asked.
    isLoading: !ready || (auth.isLoading && !changes.onboardingCompleted),
    pendingProfile: hasPending ? changes : null,
    saveProfileForLater,
    sendPendingProfile: send,
    completeOnboarding: async () => {
      if (auth.canPerformWrites || !owner) {
        try {
          await auth.completeOnboarding();
          return;
        } catch (error) {
          if (!owner || !isConnectionError(error)) throw error;
        }
      }
      await saveProfileForLater({ onboardingCompleted: true });
    },
    setCurrentUserProfile: (next, savedPicture = false) => {
      // A photo still waiting here is only laid over the profile and must not become part of it.
      auth.setCurrentUserProfile(next && isStoredPhoto(next.picture)
        ? { ...next, picture: live.current.auth.currentUserProfile?.picture } : next);
      // Called after a save on the server, which is newer than what waits here. A picture that
      // was not part of that save still has to be sent.
      if (owner && next?.id === owner && (changes.name !== undefined || (savedPicture && changes.picture !== undefined))) {
        void change(owner, ({ name: _name, picture, ...rest }) =>
          picture !== undefined && !savedPicture ? { ...rest, picture } : rest).catch(() => {});
      }
    },
  };
}
