import { MotionButton, useStepMotion } from '@/components/ui/motion';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BookletScanner } from '@/components/booklet-scanner';
import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { Asset } from 'expo-asset';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LegalLinks } from '@/components/legal-links';
import { OnboardingBuddy } from '@/components/onboarding-buddy';
import { HikingStyleChoices, OnboardingPlanPreview } from '@/components/onboarding-plan';
import { FriendsList } from '@/components/friends-list';
import { FriendSearchModal } from '@/components/friend-search-modal';
import { useFriendSearch } from '@/lib/use-friend-search';
import { Design, Fonts } from '@/constants/theme';
import {
  updateCurrentUserProfile,
  uploadProfileImage,
  type ProfileOverviewData,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { resolveBundledImageUri, type UploadableImage } from '@/lib/image-upload';
import {
  isNetworkUnavailableError,
  OFFLINE_REFRESH_MESSAGE,
  requireOnlineForWrite,
} from '@/lib/offline-write';
import { fetchStampsOverviewData, queryKeys, useFriendsOverviewQuery } from '@/lib/queries';
import { hikingStyles, type HikingStyle, type HikingStyleSelection } from '@/lib/onboarding-plan';
import { GrainOverlay } from '@/components/page-shell';
import {
  clearOnboardingPlanDraft,
  readOnboardingPlanDraft,
  saveOnboardingPlanDraft,
} from '@/lib/onboarding-plan-draft';
import { adoptGuestTourSuggestions, clearGuestTourSuggestions } from '@/lib/guest-tour-suggestions';

const DEFAULT_AVATARS = [
  { id: 'bear', label: 'Bär', source: require('@/assets/images/avatars/bear.webp') },
  { id: 'fox', label: 'Fuchs', source: require('@/assets/images/avatars/fox.webp') },
  { id: 'lynx', label: 'Luchs', source: require('@/assets/images/avatars/lynx.webp') },
] as const;
const STEPS = {
  welcome: { label: 'Willkommen', icon: 'map', title: 'Deine erste Stempelrunde im Harz', copy: 'Entdecke, wie Buddy aus deinem Zeitbudget und einem Startpunkt eine Wanderrunde mit Rückweg plant.' },
  demo: { label: 'Beispielrunde', icon: 'navigation', title: 'So könnte deine Runde aussehen', copy: 'Du gibst Zeit und Startpunkt vor. Buddy sucht eine passende Runde und plant den Rückweg mit ein.' },
  style: { label: 'Dein Wandertyp', icon: 'compass', title: 'Wie willst du heute wandern?', copy: 'Deine Wahl stellt Wanderzeit und Anzahl der Stempelstellen für die Tourenplanung ein. Du kannst beides später ändern.' },
  plan: { label: 'Dein Start', icon: 'flag', title: 'Dein Start in den Harz', copy: 'Wähle im Tourenplaner deinen Startpunkt und lass dir passende Runden vorschlagen.' },
  name: { label: 'Dein Name', icon: 'edit-3', title: 'Wie dürfen wir dich nennen?', copy: 'Mit diesem Namen finden dich deine Wanderbuddies in der App.' },
  avatar: { label: 'Dein Avatar', icon: 'image', title: 'Welcher Buddy bist du?', copy: 'Wähle dein Profilbild. Du kannst auch ohne Avatar starten.' },
  location: { label: 'Standort', icon: 'map-pin', title: 'Das nächste Ziel ist ganz nah.', copy: 'Mit deinem Standort siehst du Entfernungen, Stempelstellen und Parkplätze in deiner Nähe.' },
  booklet: { label: 'Stempelheft', icon: 'camera', title: 'Schon Stempel gesammelt?', copy: 'Übernimm die Stempel aus deinem Wanderpass einfach per Kamera.' },
  friends: { label: 'Wanderbuddies', icon: 'users', title: 'Zusammen macht’s mehr Spaß.', copy: 'Finde deine Freunde, vergleicht eure Stempel und plant das nächste Abenteuer.' },
} as const;

type Step = keyof typeof STEPS;
const PROFILE_STEPS = ['name', 'avatar', 'location', 'booklet', 'friends'] as const;

type LoginClaims = {
  sub?: string;
  given_name?: string;
  name?: string;
  nickname?: string;
  picture?: string;
};

// `bundledAsset` marks a bundled default avatar (`require` module id) whose readable
// file URI is only resolved when it is uploaded, never while it is being selected.
type SelectedImage = UploadableImage & { bundledAsset?: number };

type SaveProfileOptions = {
  showValidationAlert?: boolean;
  showErrorAlert?: boolean;
};

type ActionButtonProps = Omit<PressableProps, 'style'> & Pick<ViewProps, 'style'> & {
  label: string;
  variant?: 'primary' | 'secondary';
};

type LocationPermissionState = 'unknown' | 'checking' | 'granted' | 'denied';

function getInitialProfileName(rawValue?: string | null) {
  const trimmedValue = (rawValue || '').trim();
  if (!trimmedValue) {
    return '';
  }

  const [valueBeforeAt] = trimmedValue.split('@');
  const normalizedValue = valueBeforeAt.trim();
  return normalizedValue || trimmedValue;
}

function ActionButton({
  label,
  variant = 'secondary',
  disabled,
  style,
  ...props
}: ActionButtonProps) {
  return (
    <MotionButton
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      style={[
        styles.actionButton,
        variant === 'primary' ? styles.actionButtonPrimary : styles.actionButtonSecondary,
        disabled && styles.actionButtonDisabled,
        style,
      ]}
      {...props}>
      <Text
        style={[
          styles.actionButtonLabel,
          variant === 'primary' ? styles.actionButtonLabelPrimary : styles.actionButtonLabelSecondary,
        ]}>
        {label}
      </Text>
    </MotionButton>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [hasImportedStamps, setHasImportedStamps] = useState(false);
  const isFocused = useIsFocused();
  const { variant: requestedVariant } = useLocalSearchParams<{ variant?: string }>();
  const explicitVariant = requestedVariant === 'a' || requestedVariant === 'b';
  const queryClient = useQueryClient();
  const {
    accessToken,
    authError,
    canPerformWrites,
    currentUserProfile,
    hasCompletedOnboarding,
    isAuthenticated,
    completeOnboarding,
    isLoading,
    logout,
    setCurrentUserProfile,
  } = useAuth();
  const claims = useIdTokenClaims<LoginClaims>();
  const [restoredVariant, setRestoredVariant] = useState<'a' | 'b'>('a');
  const variant = explicitVariant ? requestedVariant : restoredVariant;
  const [step, setStep] = useState<Step>('welcome');
  const [selection, setSelection] = useState<HikingStyleSelection | null>(null);
  const style = selection === 'none' ? null : selection;
  const [draftReady, setDraftReady] = useState(false);
  const [skipTour, setSkipTour] = useState(false);
  const [wantsProfile, setWantsProfile] = useState(false);
  // A round planned as a guest and moved to this account after signing in.
  const [hasGuestTour, setHasGuestTour] = useState(false);
  const actionPending = useRef(false);
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const headingRef = useRef<Text>(null);
  const [locationPermission, setLocationPermission] = useState<LocationPermissionState>('unknown');
  const [locationError, setLocationError] = useState<string | null>(null);
  const { data: friendsOverview } = useFriendsOverviewQuery();
  const friendSearch = useFriendSearch(friendsOverview);
  const { closeSearchModal, setIsSearchModalVisible, sentRequestItems } = friendSearch;
  const [profileName, setProfileName] = useState('');
  const [profilePicture, setProfilePicture] = useState<string | null>(null);
  const [selectedProfileImage, setSelectedProfileImage] = useState<SelectedImage | null>(null);
  // The photo behind the "Eigenes Foto" tile: the picture the account arrived with
  // (e.g. from SSO) or a newly picked one, so it can be reselected without picking again.
  const [ownPhoto, setOwnPhoto] = useState<{ image: SelectedImage | null; url: string | null }>({ image: null, url: null });
  // Follows the account's picture until the person makes a choice, since the profile can load late.
  const selectedAvatarRef = useRef<string | null>(null);
  // Bumped on every sign-out so a photo picked in an old session is not adopted by the next one.
  const sessionEpochRef = useRef(0);
  selectedAvatarRef.current = selectedAvatar;
  const [isProfileSaving, setIsProfileSaving] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const hasPrefetchedListRef = useRef(false);
  const profileSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const accountId = claims?.sub ?? currentUserProfile?.id ?? null;
  const matchingCurrentUserProfile =
    claims?.sub && currentUserProfile?.id === claims.sub ? currentUserProfile : null;

  const fallbackProfileName = getInitialProfileName(
    matchingCurrentUserProfile?.name || claims?.name || claims?.nickname || claims?.given_name || ''
  );
  const effectiveProfilePicture = selectedProfileImage?.uri || profilePicture || null;
  useEffect(() => {
    if (isFocused && !isLoading) {
      void AsyncStorage.setItem('hwb-onboarding-seen', '1').catch(() => {});
    }
  }, [isFocused, isLoading]);

  const currentStep = STEPS[step];
  // New accounts always walk through the profile steps; the sample tour is optional.
  // Returning accounts can still opt into them from the plan step.
  const includeProfile = isAuthenticated && (!hasCompletedOnboarding || wantsProfile);
  const tourSteps: readonly Step[] = skipTour && includeProfile
    ? []
    : ['demo', 'style', ...(variant === 'b' ? ['plan' as const] : [])];
  const steps: readonly Step[] = ['welcome', ...tourSteps, ...(includeProfile ? PROFILE_STEPS : [])];
  const stepIndex = steps.indexOf(step);
  const stepMotion = useStepMotion(stepIndex);
  const isPlanStep = step === 'plan' || (step === 'style' && variant === 'a');
  const isProfileStep = (PROFILE_STEPS as readonly Step[]).includes(step);
  const completesHere = step === 'friends' || (isPlanStep && !includeProfile);
  const isRestoringDraft = isAuthenticated && !draftReady;
  const tourStyle = skipTour ? null : style;
  const busy = isProfileSaving || isAdvancing || isLoading || isRestoringDraft;
  const plannerLabel = hasGuestTour && tourStyle ? 'Zu deiner Tour' : tourStyle ? 'Zur Tourenplanung' : 'Zu den Stempelstellen';
  // Guests plan their first round before signing in and sign in to save it.
  const guestPlans = isPlanStep && !isAuthenticated && !!style;
  // Login failures belong to /login. The profile steps also use authError for local save failures.
  const errorMessage = isProfileStep ? authError : null;
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFocused || !isAuthenticated || isLoading || draftReady) return;
    let active = true;
    const userId = claims?.sub;
    void readOnboardingPlanDraft(accountId).then(async (draft) => {
      // An explicitly requested variant only resumes drafts made in that variant.
      if (!active || !draft || (explicitVariant && draft.variant !== requestedVariant)) {
        // A guest round only belongs to the account that continues its draft.
        if (active && !draft) void clearGuestTourSuggestions().catch(() => {});
        return;
      }
      if (!draft.style) void clearGuestTourSuggestions().catch(() => {});
      const adoptedTour = !!draft.style && !!userId &&
        await adoptGuestTourSuggestions(queryClient, userId).catch(() => false);
      if (!active) return;
      if (adoptedTour && draft.style && hasCompletedOnboarding) {
        // Returning accounts go straight back to the planned round to save it.
        void clearOnboardingPlanDraft().catch(() => {});
        router.replace({ pathname: '/tours/automatic', params: { hikingStyle: draft.style, resume: '1' } });
        return;
      }
      setHasGuestTour(adoptedTour);
      // Bind a guest draft to this account so no later account can resume it;
      // without a known account it is consumed instead.
      const stored = accountId ? saveOnboardingPlanDraft(draft, accountId) : clearOnboardingPlanDraft();
      void stored?.catch(() => {});
      setRestoredVariant(draft.variant);
      setSelection(draft.style ?? 'none');
      setStep(draft.variant === 'b' ? 'plan' : 'style');
      // The draft is cleared once onboarding finishes, so a reload during the
      // profile steps still resumes the chosen tour.
    }).catch(() => {}).finally(() => {
      if (active) setDraftReady(true);
    });
    return () => { active = false; };
  }, [accountId, claims?.sub, draftReady, explicitVariant, hasCompletedOnboarding, isAuthenticated, isFocused, isLoading, queryClient, requestedVariant, router]);

  useEffect(() => {
    if (variant === 'a' && step === 'plan') setStep('style');
  }, [step, variant]);

  useEffect(() => {
    // E.g. a lost session removes the profile steps while one of them is shown.
    if (isRestoringDraft || isLoading || stepIndex >= 0 || (variant === 'a' && step === 'plan')) return;
    setSkipTour(false);
    setWantsProfile(false);
    setStep('welcome');
  }, [isRestoringDraft, isLoading, stepIndex, step, variant]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (Platform.OS === 'web' && isFocused && !isRestoringDraft && !isLoading) {
      // React Native Web renders the heading as a focusable DOM element.
      const frame = requestAnimationFrame(() => headingRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [step, isFocused, isRestoringDraft, isLoading]);

  useEffect(() => {
    if (isAuthenticated) return;
    closeSearchModal();
    setScanning(false);
  }, [closeSearchModal, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      setProfileName('');
      setProfilePicture(null);
      setSelectedProfileImage(null);
      setOwnPhoto({ image: null, url: null });
      setSelectedAvatar(null);
      sessionEpochRef.current += 1;
      setProfileSaveError(null);
      return;
    }

    const initialPicture = matchingCurrentUserProfile ? matchingCurrentUserProfile.picture ?? '' : claims?.picture ?? '';
    if (selectedAvatarRef.current === null) {
      setOwnPhoto((current) => ({ image: current.image, url: initialPicture || null }));
    }

    setProfileName(
      getInitialProfileName(
        matchingCurrentUserProfile?.name || claims?.name || claims?.nickname || claims?.given_name || ''
      )
    );
    setProfilePicture(matchingCurrentUserProfile ? matchingCurrentUserProfile.picture ?? '' : claims?.picture ?? '');
    setProfileSaveError(null);
  }, [
    claims?.given_name,
    claims?.name,
    claims?.nickname,
    claims?.picture,
    matchingCurrentUserProfile,
    isAuthenticated,
  ]);

  useEffect(() => {
    let isMounted = true;

    async function loadLocationPermission() {
      try {
        const status = await Location.getForegroundPermissionsAsync();
        if (!isMounted) {
          return;
        }

        setLocationPermission(status.granted ? 'granted' : status.status === 'denied' ? 'denied' : 'unknown');
      } catch (error) {
        if (!isMounted) {
          return;
        }

        setLocationError(
          error instanceof Error ? error.message : 'Standortberechtigung konnte nicht gelesen werden.'
        );
      }
    }

    void loadLocationPermission();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!accessToken || !isAuthenticated || hasPrefetchedListRef.current) {
      return;
    }

    hasPrefetchedListRef.current = true;
    let cancelled = false;

    void queryClient
      .prefetchQuery({
        queryKey: queryKeys.stampsOverview(claims?.sub),
        queryFn: () => fetchStampsOverviewData(accessToken, claims?.sub),
      })
      .catch(async (error) => {
        if (cancelled) {
          return;
        }

        if (error instanceof Error && error.name === 'UnauthorizedError') {
          await logout();
          return;
        }

        console.error('Failed to prefetch stamps list after onboarding login', error);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, claims?.sub, isAuthenticated, logout, queryClient]);

  const handlePickProfileImage = useCallback(async () => {
    if (!canPerformWrites) {
      Alert.alert('Offline', 'Profilbilder können nur online geändert werden.');
      return;
    }

    const sessionEpoch = sessionEpochRef.current;
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      mediaTypes: ['images'],
      quality: 1,
    });

    if (result.canceled || result.assets.length === 0 || sessionEpoch !== sessionEpochRef.current) {
      return;
    }

    const asset = result.assets[0];
    setProfileSaveError(null);
    const image = {
      uri: asset.uri,
      fileName: asset.fileName || `profile-${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
    };
    setSelectedAvatar('custom');
    setSelectedProfileImage(image);
    setOwnPhoto((current) => ({ ...current, image }));
  }, [canPerformWrites]);

  const handleSaveProfile = useCallback((options: SaveProfileOptions = {}): Promise<boolean> => {
    if (profileSavePromiseRef.current) {
      return profileSavePromiseRef.current;
    }

    const { showValidationAlert = true, showErrorAlert = true } = options;
    const savePromise = (async () => {
      if (!accessToken || !isAuthenticated) {
        return false;
      }

      const nextName = profileName.trim();
      if (!nextName) {
        if (showValidationAlert) {
          Alert.alert('Name fehlt', 'Bitte gib einen Namen ein.');
        }
        return false;
      }

      const nextPictureFromState = profilePicture ?? '';
      const originalPicture = matchingCurrentUserProfile ? matchingCurrentUserProfile.picture ?? '' : claims?.picture ?? '';
      const hasPictureChange = nextPictureFromState !== originalPicture;
      const hasNameChange = nextName !== fallbackProfileName;
      const hasNewSelectedImage = !!selectedProfileImage;
      if (!hasNameChange && !hasNewSelectedImage && !hasPictureChange) {
        return true;
      }

      if (!canPerformWrites) {
        setProfileSaveError(OFFLINE_REFRESH_MESSAGE);
        if (showErrorAlert) {
          Alert.alert('Offline', OFFLINE_REFRESH_MESSAGE);
        }
        return false;
      }

      setProfileSaveError(null);
      setIsProfileSaving(true);

      try {
        requireOnlineForWrite(canPerformWrites, 'Profil kann nur online gespeichert werden.');

        let nextPicture = nextPictureFromState;

        let uploadedOwnPhoto = false;
        if (selectedProfileImage) {
          const { bundledAsset, ...image } = selectedProfileImage;
          const uploadedImage = await uploadProfileImage(
            accessToken,
            bundledAsset === undefined ? image : { ...image, uri: await resolveBundledImageUri(bundledAsset) }
          );
          nextPicture = uploadedImage.url;
          uploadedOwnPhoto = selectedProfileImage === ownPhoto.image;
        }

        const updatedProfile = await updateCurrentUserProfile(accessToken, {
          name: nextName,
          picture: nextPicture,
        });

        const resolvedProfile = {
          id: matchingCurrentUserProfile?.id || claims?.sub || nextName,
          name: updatedProfile.name || nextName,
          picture: updatedProfile.picture ?? nextPicture,
          roles: matchingCurrentUserProfile?.roles,
        };

        setCurrentUserProfile(resolvedProfile);
        queryClient.setQueryData<ProfileOverviewData>(
          queryKeys.profileOverview(claims?.sub),
          (currentProfileOverview) =>
            currentProfileOverview
              ? {
                  ...currentProfileOverview,
                  name: resolvedProfile.name,
                  picture: resolvedProfile.picture,
                }
              : currentProfileOverview
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.profileOverview(claims?.sub) });
        setProfileName(resolvedProfile.name);
        setProfilePicture(resolvedProfile.picture || null);
        setSelectedProfileImage(null);
        // A picked photo now lives on the server; reselecting it must not upload it again.
        if (uploadedOwnPhoto) setOwnPhoto({ image: null, url: resolvedProfile.picture || nextPicture || null });
        setProfileSaveError(null);
        return true;
      } catch (error) {
        if (isNetworkUnavailableError(error)) {
          setProfileSaveError(error.message);
          if (showErrorAlert) {
            Alert.alert('Offline', error.message);
          }
          return false;
        }

        if (error instanceof Error && error.name === 'UnauthorizedError') {
          await logout();
          return false;
        }

        const message = error instanceof Error ? error.message : 'Unknown error';
        setProfileSaveError(message);
        if (showErrorAlert) {
          Alert.alert('Profil konnte nicht gespeichert werden', message);
        }
        return false;
      } finally {
        setIsProfileSaving(false);
      }
    })();

    profileSavePromiseRef.current = savePromise;
    void savePromise.finally(() => {
      if (profileSavePromiseRef.current === savePromise) {
        profileSavePromiseRef.current = null;
      }
    });

    return savePromise;
  }, [
    accessToken,
    fallbackProfileName,
    claims?.picture,
    claims?.sub,
    matchingCurrentUserProfile,
    isAuthenticated,
    logout,
    canPerformWrites,
    ownPhoto.image,
    profileName,
    profilePicture,
    queryClient,
    selectedProfileImage,
    setCurrentUserProfile,
  ]);

  const finish = async (choice: HikingStyle | null) => {
    if (!isAuthenticated) throw new Error('Bitte melde dich erneut an.');
    if (!hasCompletedOnboarding) await completeOnboarding();
    await clearOnboardingPlanDraft().catch(() => {});
    if (choice) {
      router.replace({ pathname: '/tours/automatic', params: { hikingStyle: choice, ...(hasGuestTour ? { resume: '1' } : {}) } });
    } else {
      router.replace('/(tabs)');
    }
  };

  const planAsGuest = async (choice: HikingStyle) => {
    try {
      // Resumed after signing in from the planned round.
      await saveOnboardingPlanDraft({ variant, style: choice });
    } catch {
      // Planning still works if browser storage is unavailable.
    }
    router.push({ pathname: '/tours/automatic', params: { hikingStyle: choice } });
  };

  const handleAdvance = async () => {
    if (busy || actionPending.current) return;
    actionPending.current = true;
    setAdvanceError(null);
    setIsAdvancing(true);
    try {
      if (step === 'style' && variant === 'b') {
        setStep('plan');
      } else if (step === 'welcome') {
        setSkipTour(false);
        setStep('demo');
      } else if (isPlanStep && includeProfile) {
        await enterProfile();
      } else if (isPlanStep) {
        if (guestPlans && style) await planAsGuest(style);
        else if (isAuthenticated) await finish(style);
        else await browseWithoutAccount();
      } else if (step === 'friends') {
        await finish(tourStyle);
      } else {
        if ((step === 'name' || step === 'avatar') && !(await handleSaveProfile())) return;
        const nextStep = steps[stepIndex + 1];
        if (nextStep) setStep(nextStep);
      }
    } catch (error) {
      setAdvanceError(error instanceof Error ? error.message : 'Bitte versuche es erneut.');
    } finally {
      actionPending.current = false;
      setIsAdvancing(false);
    }
  };

  const enterProfile = async () => {
    // Keep the confirmed tour so a reload during the profile steps resumes it.
    // Without a known account the draft is not stored, so it cannot leak to another one.
    try {
      if (accountId) await saveOnboardingPlanDraft({ variant, style }, accountId);
    } catch {
      // Continuing works without storage; only a reload would lose the tour.
    }
    setStep('name');
  };

  const openOptionalProfile = async () => {
    if (busy || actionPending.current) return;
    actionPending.current = true;
    try {
      setWantsProfile(true);
      await enterProfile();
    } finally {
      actionPending.current = false;
    }
  };

  const browseWithoutAccount = async () => {
    await clearOnboardingPlanDraft().catch(() => {});
    await clearGuestTourSuggestions().catch(() => {});
    router.replace('/(tabs)');
  };

  const handleBack = () => {
    const previousStep = steps[stepIndex - 1];
    if (!previousStep) return;
    setAdvanceError(null);
    if (previousStep === 'welcome') setSkipTour(false);
    if (step === 'name' && hasCompletedOnboarding) setWantsProfile(false);
    setStep(previousStep);
  };

  const skipSampleTour = () => {
    if (busy) return;
    setAdvanceError(null);
    setSkipTour(true);
    void clearOnboardingPlanDraft().catch(() => {});
    setStep('name');
  };

  const actionLabel =
    step === 'welcome' ? 'Beispielrunde ansehen' :
    step === 'demo' ? 'Meine Runde vorbereiten' :
    step === 'style' && variant === 'b' ? 'Meine Vorgaben ansehen' :
    isPlanStep && includeProfile ? 'Weiter zum Profil' :
    isPlanStep ? (guestPlans ? 'Tour planen' : plannerLabel) :
    step === 'friends' ? plannerLabel :
    step === 'location' && locationPermission !== 'granted' ? 'Ohne Standort weiter' :
    step === 'booklet' && !hasImportedStamps ? 'Später erfassen' : 'Weiter';

  const selectAvatar = (id: string) => {
    const avatar = DEFAULT_AVATARS.find((item) => item.id === id);
    setSelectedAvatar(id);
    setProfileSaveError(null);
    if (avatar) {
      setSelectedProfileImage({
        uri: Asset.fromModule(avatar.source).uri,
        fileName: `avatar-${id}.webp`,
        mimeType: 'image/webp',
        bundledAsset: avatar.source,
      });
    } else {
      setSelectedProfileImage(null);
      setProfilePicture('');
    }
  };

  const currentPictureSource = effectiveProfilePicture
    ? selectedProfileImage ? { uri: selectedProfileImage.uri } : buildAuthenticatedImageSource(effectiveProfilePicture, accessToken, { width: 256 })
    : null;
  const hasOwnPhoto = !!(ownPhoto.image || ownPhoto.url);
  // Default avatars are shown from the bundled module, like the tiles below. On Android release
  // builds Asset.uri is a file:///android_res/ URI, which the image view cannot open.
  const defaultAvatarSource = DEFAULT_AVATARS.find((item) => item.id === selectedAvatar)?.source;
  const previewSource = defaultAvatarSource ??
    (selectedProfileImage ? { uri: selectedProfileImage.uri } : effectiveProfilePicture ? buildAuthenticatedImageSource(effectiveProfilePicture, accessToken, { width: 256 }) : null);

  const selectOwnPhoto = (isSelected: boolean) => {
    if (isSelected || !hasOwnPhoto) {
      void handlePickProfileImage();
      return;
    }
    setSelectedAvatar('custom');
    setProfileSaveError(null);
    setSelectedProfileImage(ownPhoto.image);
    setProfilePicture(ownPhoto.url ?? '');
  };

  async function requestLocationPermission() {
    setLocationError(null);
    setLocationPermission('checking');

    try {
      const result = await Location.requestForegroundPermissionsAsync();
      setLocationPermission(result.granted ? 'granted' : result.status === 'denied' ? 'denied' : 'unknown');
    } catch (error) {
      setLocationPermission('unknown');
      setLocationError(
        error instanceof Error ? error.message : 'Standortberechtigung konnte nicht angefragt werden.'
      );
    }
  }

  if (isRestoringDraft || isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator accessibilityLabel="Deine Runde wird vorbereitet" color="#315B43" />
      </View>
    );
  }

  return (
    <LinearGradient colors={['#f7f5ef', '#f3efe6', '#f0ebe1']} style={styles.gradient}>
      <GrainOverlay />
      <StatusBar style="dark" />
      <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
        <KeyboardAvoidingView style={styles.flow} behavior={Platform.select({ ios: 'padding', android: 'height' })}>
          <View style={styles.navigation}>
            <Pressable accessibilityRole="button" accessibilityLabel="Vorheriger Schritt"
              disabled={stepIndex <= 0 || busy} aria-hidden={stepIndex <= 0}
              onPress={handleBack} style={[styles.backButton, stepIndex <= 0 && styles.hidden]}>
              <Feather name="arrow-left" size={20} color="#284C3B" />
            </Pressable>
            <Text style={styles.stepLabel}>{currentStep.label}</Text>
            <View style={styles.navigationSpacer} />
          </View>
          <View accessibilityRole="progressbar"
            aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={Math.max(0, stepIndex) + 1}
            accessibilityValue={{ min: 1, max: steps.length, now: Math.max(0, stepIndex) + 1 }}
            accessibilityLabel="Onboarding-Fortschritt" style={styles.progressRow}>
            {steps.map((id, index) => <View key={id} style={[styles.progressSegment, index <= stepIndex && styles.progressActive]} />)}
          </View>
          <Animated.ScrollView ref={scrollRef} style={[styles.stepScroll, stepMotion]} keyboardShouldPersistTaps="handled" bounces={false}
            contentContainerStyle={[styles.flowContent, step === 'style' && styles.surveyContent]}
            showsVerticalScrollIndicator={step === 'style'}>
            <View style={step === 'avatar' ? styles.pairedScene : undefined}>
              <OnboardingBuddy
                demo={step === 'demo' || (step === 'plan' && !!style)}
                stamps={step === 'plan' && style ? hikingStyles[style].minStamps : 2}
                hero={step === 'welcome'}
                cue={`${step}-${style ?? ''}`}
                icon={step === 'style' && style ? hikingStyles[style].icon : currentStep.icon}
              />
              {step === 'avatar' ? (
                <View style={styles.avatarPreview}>
                  {effectiveProfilePicture ? <Image testID="avatar-preview-image" contentFit="cover" source={previewSource} style={styles.previewImage} /> :
                    <Feather name="user" size={28} color="#496850" />}
                </View>
              ) : null}
            </View>
            <Text
              ref={headingRef} accessibilityRole="header"
              {...(Platform.OS === 'web' ? { tabIndex: -1 } : {})}
              style={[styles.flowTitle, step !== 'welcome' && styles.compactTitle]}>
              {step === 'plan' && style ? 'Deine Vorgaben für die Runde' : currentStep.title}
            </Text>
            <Text style={styles.flowCopy}>
              {step === 'plan' && !style ? 'Such dir in der Stempelliste ein erstes Ziel aus.' : currentStep.copy}
            </Text>

            {step === 'demo' ? <OnboardingPlanPreview style="collect" /> : null}
            {step === 'style' ? (
              <HikingStyleChoices selected={selection} inline={variant === 'a'} disabled={busy} onSelect={setSelection} />
            ) : null}
            {step === 'plan' ? <OnboardingPlanPreview style={style} /> : null}
            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
            {step === 'name' ? <View style={styles.inputCard}>
              <Text style={styles.inputLabel}>Dein Anzeigename</Text>
              <TextInput accessibilityLabel="Dein Anzeigename" autoCapitalize="words" maxLength={80}
                editable={!busy && canPerformWrites} onChangeText={(value) => { setProfileName(value); setProfileSaveError(null); }}
                onSubmitEditing={() => { if (profileName.trim() && canPerformWrites) void handleAdvance(); }} returnKeyType="next"
                placeholder="Zum Beispiel Alex" placeholderTextColor="#8A968A" style={styles.nameInput} value={profileName} />
              <Text style={styles.inputHint}>Ein Vorname oder Spitzname reicht. Dein Profilname ist für andere angemeldete Nutzer auffindbar.</Text>
            </View> : null}

            {step === 'avatar' ? <>
              <View style={styles.avatarGrid}>
                {[...DEFAULT_AVATARS, { id: 'custom', label: 'Eigenes Foto', source: null }].map((avatar) => {
                  const selected = selectedAvatar === avatar.id || (avatar.id === 'custom' && selectedAvatar === null && !!effectiveProfilePicture);
                  const ownPhotoSource = avatar.id !== 'custom' ? null :
                    selected && effectiveProfilePicture ? currentPictureSource :
                    ownPhoto.image ? { uri: ownPhoto.image.uri } :
                    ownPhoto.url ? buildAuthenticatedImageSource(ownPhoto.url, accessToken, { width: 256 }) : null;
                  return <Pressable key={avatar.id} accessibilityRole="radio" accessibilityLabel={avatar.label} aria-checked={selected}
                    accessibilityState={{ checked: selected, disabled: busy || !canPerformWrites }} disabled={busy || !canPerformWrites}
                    onPress={() => avatar.id === 'custom' ? selectOwnPhoto(selected) : selectAvatar(avatar.id)} style={[styles.avatarOption, selected && styles.avatarOptionSelected]}>
                    {avatar.source ? <Image accessibilityLabel="" accessible={false} source={avatar.source} contentFit="cover" style={styles.choiceImage} /> :
                      ownPhotoSource ? <Image accessibilityLabel="Dein eigenes Foto" source={ownPhotoSource} contentFit="cover" style={styles.choiceImage} /> :
                      <View style={styles.noneAvatar}><Feather name="camera" size={35} color="#788779" /></View>}
                    <Text style={[styles.avatarLabel, selected && styles.avatarLabelSelected]}>{avatar.label}</Text>
                    {selected ? <View style={styles.selectionCheck}><Feather name="check" size={14} color="white" /></View> : null}
                  </Pressable>;
                })}
              </View>
              <Pressable accessibilityRole="radio" accessibilityLabel="Kein Avatar" aria-checked={selectedAvatar === 'none' || !effectiveProfilePicture}
                accessibilityState={{ checked: selectedAvatar === 'none' || !effectiveProfilePicture, disabled: busy || !canPerformWrites }}
                disabled={busy || !canPerformWrites} onPress={() => selectAvatar('none')}
                style={[styles.noAvatarButton, (selectedAvatar === 'none' || !effectiveProfilePicture) && styles.avatarOptionSelected]}>
                <Text style={styles.avatarLabel}>Kein Avatar</Text>
                {selectedAvatar === 'none' || !effectiveProfilePicture ? <Feather name="check" size={18} color="#41664A" /> : null}
              </Pressable>
              <Text style={styles.guidance}>Dein Avatar ist für andere angemeldete Nutzer auffindbar.</Text>
            </> : null}

            {step === 'location' ? <View style={styles.inputCard}>
              <View style={styles.infoRow}><Feather name="compass" size={22} color="#315B43" /><View style={styles.permissionBody}>
                <Text style={styles.cardTitle}>Orientierung unterwegs</Text><Text style={styles.cardCopy}>Entfernungen auf einen Blick – direkt auf deiner Karte.</Text>
              </View></View>
              <ActionButton disabled={locationPermission === 'checking' || locationPermission === 'granted'}
                label={locationPermission === 'granted' ? 'Standort ist aktiviert' : locationPermission === 'checking' ? 'Wird geprüft…' : locationPermission === 'denied' ? 'Standort erneut anfragen' : 'Standort aktivieren'}
                onPress={requestLocationPermission} variant="secondary" />
              {locationPermission === 'denied' ? <Text style={styles.guidance}>Kein Problem, du kannst ohne Standort starten. Wenn die Anfrage nicht mehr erscheint, erlaube den Zugriff in deinen Geräte- oder Browsereinstellungen.</Text> : null}
              {locationError ? <Text style={styles.errorText}>{locationError}</Text> : null}
              <Text style={styles.inputHint}>Die Freigabe ist freiwillig und lässt sich in deinen Geräte- oder Browsereinstellungen ändern.</Text>
            </View> : null}

            {step === 'friends' ? <View style={styles.inputCard}>
              <ActionButton disabled={!accessToken || !canPerformWrites || busy} label="Wanderbuddies finden" onPress={() => setIsSearchModalVisible(true)} variant="secondary" />
              {sentRequestItems.length > 0 ? <View style={styles.sentRequestsBox}><Text style={styles.sentRequestsTitle}>Deine Anfragen sind unterwegs</Text><FriendsList items={sentRequestItems} /></View> :
                <Text style={styles.guidance}>Auch allein beginnt ein gutes Abenteuer. Freunde kannst du jederzeit später hinzufügen.</Text>}
            </View> : null}
            {step === 'booklet' ? <View style={styles.inputCard}>
              <View style={styles.infoRow}><Feather name="book-open" size={22} color="#315B43" /><View style={styles.permissionBody}>
                <Text style={styles.cardTitle}>Wanderpass zur Hand?</Text><Text style={styles.cardCopy}>Fotografiere die Seiten, Buddy erkennt deine Stempel und du bestätigst sie.</Text>
              </View></View>
              <ActionButton disabled={busy || !canPerformWrites} label="Stempelheft per Kamera erfassen"
                onPress={() => setScanning(true)} variant="secondary" />
              <Text style={styles.inputHint}>Kein Problem, wenn nicht: Den Import kannst du jederzeit später im Profil oder in der Stempelliste nachholen.</Text>
            </View> : null}
            {isAuthenticated && isPlanStep && !includeProfile ? <View style={styles.inputCard}>
              <Text style={styles.cardTitle}>Schon Stempel gesammelt?</Text>
              <Text style={styles.cardCopy}>Übernimm sie aus deinem Wanderpass. Das geht auch später im Profil.</Text>
              <ActionButton disabled={busy} label="Stempelheft per Kamera erfassen" onPress={() => setScanning(true)} variant="secondary" />
            </View> : null}
            {profileSaveError && isProfileStep ? <Text accessibilityRole="alert" style={styles.errorText}>{profileSaveError}</Text> : null}
            {step === 'welcome' ? <LegalLinks /> : null}
          </Animated.ScrollView>
          <View style={styles.flowDock}>
            <ActionButton
              disabled={busy ||
                (step === 'style' && selection === null) ||
                (completesHere && isAuthenticated && !hasCompletedOnboarding && !canPerformWrites) ||
                (step === 'name' && !profileName.trim()) ||
                locationPermission === 'checking'}
              label={isAdvancing ? 'Wird vorbereitet…' : actionLabel}
              onPress={() => void handleAdvance()} variant="primary" style={styles.bottomButton}
            />
            {includeProfile && (step === 'welcome' || step === 'demo') ? (
              <>
                <ActionButton disabled={busy} label="Beispielrunde überspringen" onPress={skipSampleTour} />
                <Text style={styles.footerNote}>Eine Runde planen kannst du jederzeit später unter Touren.</Text>
              </>
            ) : isPlanStep && selection !== null && isAuthenticated && !includeProfile ? (
              <ActionButton
                disabled={busy || !canPerformWrites}
                label="Profil zuerst einrichten" onPress={() => void openOptionalProfile()}
              />
            ) : !isAuthenticated && (step === 'welcome' || guestPlans) ? (
              <ActionButton disabled={busy} label="Ohne Konto stöbern" onPress={() => void browseWithoutAccount()} />
            ) : null}
            {guestPlans ? (
              <Text style={styles.footerNote}>Planen geht ohne Konto. Zum Speichern deiner Tour meldest du dich danach an.</Text>
            ) : null}
            {step === 'name' && !canPerformWrites ? (
              <Text style={styles.footerNote}>Deinen Namen kannst du nur mit einer Verbindung ändern.</Text>
            ) : null}
            {advanceError ? <Text accessibilityRole="alert" style={styles.errorText}>{advanceError}</Text> : null}
            {isAuthenticated && !hasCompletedOnboarding && !canPerformWrites && completesHere ? (
              <Text style={styles.footerNote}>Zum Abschließen brauchst du eine Verbindung.</Text>
            ) : null}
          </View>
        </KeyboardAvoidingView>

        {scanning && <BookletScanner onClose={() => setScanning(false)} onSaved={() => setHasImportedStamps(true)} />}
        <FriendSearchModal search={friendSearch} hint="Profile kannst du nach dem Onboarding in der Freunde-Ansicht oeffnen." />
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center', backgroundColor: '#F7F5EF' },
  stepScroll: { flex: 1, minHeight: 0 },
  noAvatarButton: { minHeight: 52, borderWidth: 2, borderColor: '#E1E4D8', borderRadius: 18, backgroundColor: '#e8dfcf', padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  flow: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  navigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 12 },
  backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#E7EBDD' },
  stepLabel: { color: '#315B43', fontWeight: '600', fontSize: 14 },
  navigationSpacer: { width: 48 },
  hidden: { opacity: 0 },
  progressRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 28, marginTop: 18 },
  progressSegment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: '#DCE1D4' },
  progressActive: { backgroundColor: '#41664A' },
  flowContent: { paddingHorizontal: 28, paddingTop: 20, paddingBottom: 24, gap: 16 },
  surveyContent: { paddingTop: 12, gap: 12 },
  compactTitle: { fontSize: 28, lineHeight: 34 },
  pairedScene: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 27 },
  avatarPreview: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#E4E9D9', alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#FFFFFF' },
  previewImage: { width: '100%', height: '100%', borderRadius: 32 },
  flowTitle: { fontFamily: Fonts.serif, color: '#21382B', fontSize: 32, lineHeight: 39, textAlign: 'center' },
  flowCopy: { color: '#4D604F', fontSize: 15, lineHeight: 23, textAlign: 'center', marginBottom: 6 },
  guidance: { color: '#697361', fontSize: 13, lineHeight: 20, textAlign: 'center' },
  inputCard: { padding: 20, backgroundColor: '#FFFFFFCC', borderRadius: 24, gap: 16 },
  inputLabel: { color: '#36503C', fontSize: 13, fontWeight: '600' },
  nameInput: { color: '#21382B', backgroundColor: '#F4F6ED', borderWidth: 1, borderColor: '#7F9373', borderRadius: 16, padding: 16, fontSize: 20, minHeight: 58 },
  inputHint: { color: '#6C7666', fontSize: 12, lineHeight: 18 },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  avatarOption: { width: '47%', borderWidth: 2, borderColor: '#E1E4D8', borderRadius: 24, padding: 12, alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF99' },
  avatarOptionSelected: { borderColor: '#41664A', backgroundColor: '#E7EDDE' },
  choiceImage: { width: 82, height: 82, borderRadius: 41 },
  noneAvatar: { width: 82, height: 82, borderRadius: 41, backgroundColor: '#EBEEE5', alignItems: 'center', justifyContent: 'center' },
  avatarLabel: { color: '#64725E', fontSize: 14 },
  avatarLabelSelected: { color: '#315B43', fontWeight: '700' },
  selectionCheck: { position: 'absolute', top: 10, right: 10, backgroundColor: '#41664A', width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  infoRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  flowDock: { flexShrink: 0, paddingHorizontal: 28, paddingTop: 12, paddingBottom: 16, gap: 10, backgroundColor: '#F3EFE6' },
  gradient: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  cardTitle: {
    color: '#263127',
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  cardCopy: {
    color: Design.color.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  errorText: {
    color: '#8a2d1f',
    fontSize: 12,
    lineHeight: 18,
    marginTop: -2,
  },
  actionButton: {
    minHeight: 52,
    borderRadius: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 0,
    flexShrink: 0,
  },
  actionButtonPrimary: {
    backgroundColor: '#397b52',
  },
  actionButtonSecondary: {
    backgroundColor: '#e8dfcf',
  },
  actionButtonDisabled: {
    opacity: 0.7,
  },
  actionButtonLabel: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '500',
  },
  actionButtonLabelPrimary: {
    color: '#f5f3ee',
  },
  actionButtonLabelSecondary: {
    color: '#374337',
  },
  permissionBody: {
    flex: 1,
    gap: 4,
  },
  sentRequestsBox: {
    marginTop: 6,
    backgroundColor: '#f8f6f1',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  sentRequestsTitle: {
    color: '#263127',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  bottomButton: {
    width: '100%',
    minHeight: 58,
    borderRadius: 22,
  },
  footerNote: {
    color: '#4D604F',
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
});
