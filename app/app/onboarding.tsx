import { showMessage } from '@/lib/confirm-action';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { MotionButton, useStepMotion } from '@/components/ui/motion';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BookletScanner } from '@/components/booklet-scanner';
import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from 'expo-router/react-navigation';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Animated,
  Text,
  TextInput,
  View,
  type PressableProps,
  type ViewProps,
  type ScrollViewInstance,
  type TextInstance,
} from 'react-native';
import { WideFill } from '@/components/wide-fill';
import { SafeAreaView } from '@/components/safe-area';

import { EmperorProfileExample } from '@/components/emperor-profile-example';
import { VisitResetExample } from '@/components/visit-reset-example';
import { LegalLinks } from '@/components/legal-links';
import { AppearanceTiles } from '@/components/profile/appearance-settings';
import { OnboardingBuddy } from '@/components/onboarding-buddy';
import { FriendsList } from '@/components/friends-list';
import { FriendSearchModal } from '@/components/friend-search-modal';
import { useFriendSearch } from '@/lib/use-friend-search';
import { Fonts, LaunchBackground } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import {
  updateCurrentUserProfile,
  uploadProfileImage,
  type ProfileOverviewData,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { DEFAULT_AVATAR_PICTURES } from '@/lib/default-avatars';
import { isStoredPhoto, profileImageToDataUri, storedPhotoToUpload, type UploadableImage } from '@/lib/image-upload';
import {
  isNetworkUnavailableError,
  NetworkUnavailableError,
} from '@/lib/offline-write';
import { isConnectionError } from '@/lib/pending-profile';
import { useNewsletterConsent } from '@/lib/newsletter-consent';
import { fetchStampsOverviewData, queryKeys, useFriendsOverviewQuery, useToursOverviewQuery } from '@/lib/queries';
import { resetTo } from '@/lib/reset-navigation';
import { normalizeUserId } from '@/lib/tour-creator';
import { useStepBack } from '@/hooks/use-step-back';
import { BackButton, GrainOverlay } from '@/components/page-shell';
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
  welcome: { label: 'Willkommen', icon: 'map', title: 'Deine erste Stempelrunde im Harz', copy: 'Entdecke, wie Buddy aus einem Startpunkt und deinem Wandertyp eine Wanderrunde mit Rückweg plant.' },
  demo: { label: 'Beispielrunde', icon: 'navigation', title: 'So könnte deine Runde aussehen', copy: 'Du wählst Startpunkt und Wandertyp. Buddy sucht eine passende Runde und plant den Rückweg mit ein.' },
  name: { label: 'Dein Name', icon: 'edit-3', title: 'Wie dürfen wir dich nennen?', copy: 'Ein Spitzname reicht. Andere angemeldete Nutzer können dich so finden.' },
  avatar: { label: 'Dein Avatar', icon: 'image', title: 'Welcher Buddy bist du?', copy: 'Wähle dein Profilbild. Ein eigenes Foto sehen andere nach einer kurzen Prüfung. Du kannst auch ohne Avatar starten.' },
  location: { label: 'Standort', icon: 'map-pin', title: 'Das nächste Ziel ist ganz nah.', copy: 'Mit deinem Standort siehst du Entfernungen, Stempelstellen und Parkplätze in deiner Nähe.' },
  booklet: { label: 'Stempelheft', icon: 'camera', title: 'Schon Stempel gesammelt?', copy: 'Übernimm die Stempel aus deinem Wanderpass einfach per Kamera.' },
  visits: { label: 'Besuche löschen', icon: 'rotate-ccw', title: 'Falscher Stempel?', copy: 'Kein Problem: Du kannst jeden Besuch wieder löschen.' },
  friends: { label: 'Wanderbuddies', icon: 'users', title: 'Zusammen macht’s mehr Spaß.', copy: 'Finde deine Freunde, vergleicht eure Stempel und plant das nächste Abenteuer.' },
  newsletter: { label: 'Newsletter', icon: 'mail', title: 'Dürfen wir dir schreiben?', copy: 'Der Newsletter ist freiwillig. Du kannst deine Entscheidung jederzeit im Profil ändern.' },
  done: { label: 'Fertig', icon: 'award', title: 'Geschafft!', copy: 'Dein Profil ist eingerichtet.' },
} as const;

type Step = keyof typeof STEPS;
// The padding below the wording does not have to be scrolled into view.
const WORDING_END_TOLERANCE = 48;
const PROFILE_STEPS = ['name', 'avatar', 'location', 'booklet', 'visits', 'friends', 'newsletter', 'done'] as const;

type LoginClaims = {
  sub?: string;
  given_name?: string;
  name?: string;
  nickname?: string;
  picture?: string;
};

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
  const styles = useStyles();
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
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [hasImportedStamps, setHasImportedStamps] = useState(false);
  const isFocused = useIsFocused();
  const { variant: requestedVariant, profile, intro } = useLocalSearchParams<{ variant?: string; profile?: string; intro?: string }>();
  // LaunchScreenHost still covers this screen; the welcome step starts once it is dismissed.
  const launching = intro === '1';
  // Coming from the round planned as a guest: the profile steps follow, with a
  // note when that round was saved.
  const savedGuestTour = profile === 'saved';
  const startAtProfile = savedGuestTour || profile === '1';
  const explicitVariant = requestedVariant === 'a' || requestedVariant === 'b';
  const queryClient = useQueryClient();
  const {
    accessToken,
    authError,
    canPerformWrites,
    isOffline,
    currentUserProfile,
    hasCompletedOnboarding,
    isAuthenticated,
    completeOnboarding,
    isLoading,
    logout,
    saveProfileForLater,
    sendPendingProfile,
    setCurrentUserProfile,
  } = useAuth();
  // Without a connection the entries wait on this device. That needs to know the account.
  const canEditProfile = canPerformWrites || !!currentUserProfile;
  const claims = useIdTokenClaims<LoginClaims>();
  const [restoredVariant, setRestoredVariant] = useState<'a' | 'b'>('a');
  const variant = explicitVariant ? requestedVariant : restoredVariant;
  const [step, setStep] = useState<Step>(startAtProfile ? 'name' : 'welcome');
  const [draftReady, setDraftReady] = useState(false);
  const [skipTour, setSkipTour] = useState(startAtProfile);
  const [wantsProfile, setWantsProfile] = useState(false);
  const actionPending = useRef(false);
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const headingRef = useRef<TextInstance>(null);
  const [locationPermission, setLocationPermission] = useState<LocationPermissionState>('unknown');
  const [locationError, setLocationError] = useState<string | null>(null);
  const { data: friendsOverview } = useFriendsOverviewQuery();
  const { data: tours } = useToursOverviewQuery();
  const newsletter = useNewsletterConsent('onboarding');
  // With large text or on small screens the wording continues below the buttons. Agreeing needs
  // its end on screen once; "Nein" is always possible.
  const [wording, setWording] = useState<{ text: string; seen: boolean } | null>(null);
  // A changed wording (see the 409 of the server) has to be read again.
  const wordingSeen = wording && wording.text === newsletter.text ? wording.seen : null;
  const scrollMetrics = useRef({ offset: 0, height: 0, content: 0 });
  const measureScroll = (change: Partial<typeof scrollMetrics.current>) => {
    const metrics = Object.assign(scrollMetrics.current, change);
    const { text } = newsletter;
    if (step !== 'newsletter' || !text || !metrics.height || !metrics.content) return;
    const atEnd = metrics.offset + metrics.height >= metrics.content - WORDING_END_TOLERANCE;
    setWording((current) => current?.text === text && (current.seen || !atEnd) ? current : { text, seen: atEnd });
  };
  const measureScrollRef = useRef(measureScroll);
  measureScrollRef.current = measureScroll;
  useEffect(() => {
    // Read a new wording from its start. One of the same height causes no layout event, so
    // measure again once the layout had time to settle.
    if (scrollMetrics.current.offset) scrollRef.current?.scrollTo({ y: 0, animated: false });
    scrollMetrics.current.offset = 0;
    const timer = setTimeout(() => measureScrollRef.current({}), 100);
    return () => clearTimeout(timer);
  }, [newsletter.text]);
  const friendSearch = useFriendSearch(friendsOverview);
  const { closeSearchModal, setIsSearchModalVisible, sentRequestItems } = friendSearch;
  const [profileName, setProfileName] = useState('');
  const [profilePicture, setProfilePicture] = useState<string | null>(null);
  const [selectedProfileImage, setSelectedProfileImage] = useState<UploadableImage | null>(null);
  // The photo behind the "Eigenes Foto" tile: the picture the account arrived with
  // (e.g. from SSO) or a newly picked one, so it can be reselected without picking again.
  const [ownPhoto, setOwnPhoto] = useState<{ image: UploadableImage | null; url: string | null }>({ image: null, url: null });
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
    if (isFocused && !isLoading && !launching) {
      void AsyncStorage.setItem('hwb-onboarding-seen', '1').catch(() => {});
    }
  }, [isFocused, isLoading, launching]);

  const currentStep = STEPS[step];
  // New accounts land here straight from the sign-in link: confirm that it worked.
  const greetsNewAccount = step === 'welcome' && isAuthenticated && !hasCompletedOnboarding;
  // The profile falls back to the account id when it has no name yet.
  const greetingName = fallbackProfileName === accountId ? '' : fallbackProfileName;
  // New accounts always walk through the profile steps; the sample tour is optional.
  // Returning accounts can still opt into them from the plan step.
  const includeProfile = isAuthenticated && (!hasCompletedOnboarding || wantsProfile);
  const tourSteps: readonly Step[] = skipTour && includeProfile
    ? []
    : ['demo'];
  const newsletterUnavailable = newsletter.isOffline || newsletter.loadFailed || (!!newsletter.consent && !newsletter.text);
  // Asked only while an answer is open. Without the wording (offline, failed) it is left out,
  // but never taken away while it is shown.
  const asksNewsletter = step === 'newsletter' ||
    !(newsletterUnavailable || newsletter.consent?.granted);
  const profileSteps = PROFILE_STEPS.filter((id) => id !== 'newsletter' || asksNewsletter);
  const steps: readonly Step[] = ['welcome', ...tourSteps, ...(includeProfile ? profileSteps : [])];
  const stepIndex = steps.indexOf(step);
  const stepMotion = useStepMotion(stepIndex);
  // After the sample round the planner itself asks for start and hiking style.
  const isPlanStep = step === 'demo';
  const isProfileStep = (PROFILE_STEPS as readonly Step[]).includes(step);
  const completesHere = step === 'done' || (isPlanStep && !includeProfile);
  const { confirmedOffline } = useSteadyConnectivity();
  const completionNeedsConnection = completesHere && isAuthenticated && !hasCompletedOnboarding && !currentUserProfile &&
    (confirmedOffline || (!isOffline && !canPerformWrites));
  const isRestoringDraft = isAuthenticated && !draftReady;
  // Someone who has a round is done; the planner stays available as the second choice.
  // The own tours also count when the note about the saved round got lost on the way here.
  const hasSavedTour = savedGuestTour ||
    (!!accountId && !!tours?.some((tour) => normalizeUserId(tour.createdBy) === normalizeUserId(accountId)));
  const plansNext = !hasSavedTour && !skipTour;
  // Planning needs the server. Offline it waits, and the stamps come first instead.
  const plannerLocked = confirmedOffline && completesHere;
  const plansLater = plannerLocked && step === 'done' && plansNext;
  const busy = isProfileSaving || isAdvancing || isLoading || isRestoringDraft;
  const stepTitle = greetsNewAccount
    ? greetingName ? `Willkommen, ${greetingName}!` : 'Willkommen!'
    : step === 'done' && completionNeedsConnection ? 'Fast geschafft!' : currentStep.title;
  const stepCopy = step !== 'done' ? currentStep.copy
    : plansLater ? 'Dein Profil ist eingerichtet. Entdecke schon mal die Stempelstellen im Harz. Deine erste Runde planst du, sobald du wieder online bist.'
    : hasSavedTour ? 'Dein Profil ist eingerichtet und deine Runde wartet in „Meine Touren“. Viel Spaß beim Wandern!'
    : plansNext ? 'Dein Profil ist eingerichtet. Jetzt kannst du deine erste Runde planen.'
    : 'Dein Profil ist eingerichtet. Entdecke jetzt die Stempelstellen im Harz.';
  const destinations = {
    planner: 'Zur Tourenplanung', tours: 'Zu deinen Touren', stamps: 'Zu den Stempelstellen',
  } as const;
  const nextDestination = plansNext && !plansLater ? 'planner' : hasSavedTour ? 'tours' : 'stamps';
  // After an unconfirmed "Ja" the answer is unknown, so "Nein" would be a false promise.
  const answersNewsletter = step === 'newsletter' && !newsletterUnavailable && !newsletter.consent?.granted &&
    !(newsletter.saveError && !newsletter.consent);
  // Guests plan their first round before signing in and sign in to save it.
  const planningOffline = plannerLocked && isPlanStep;
  const completionHint = completionNeedsConnection ? 'Zum Abschließen brauchst du eine Verbindung.' : undefined;
  const plannerHint = completionHint ?? (plannerLocked ? 'Nur mit Internetverbindung' : undefined);
  const guestPlans = isPlanStep && !isAuthenticated;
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
      const adoptedTour = !!userId &&
        (await adoptGuestTourSuggestions(queryClient, userId).catch(() => false));
      if (!active) return;
      if (adoptedTour) {
        // The guest already chose to save: the round is saved right away,
        // new accounts set up their profile afterwards.
        void clearOnboardingPlanDraft().catch(() => {});
        resetTo(router, { pathname: '/tours/automatic', params: { onboarding: '1', resume: '1', autosave: '1' } });
        return;
      }
      // Bind a guest draft to this account so no later account can resume it;
      // without a known account it is consumed instead.
      const stored = accountId ? saveOnboardingPlanDraft(draft, accountId) : clearOnboardingPlanDraft();
      void stored?.catch(() => {});
      setRestoredVariant(draft.variant);
      setStep('demo');
      // The draft is cleared once onboarding finishes, so a reload during the
      // profile steps still resumes the chosen tour.
    }).catch(() => {}).finally(() => {
      if (active) setDraftReady(true);
    });
    return () => { active = false; };
  }, [accountId, claims?.sub, draftReady, explicitVariant, hasCompletedOnboarding, isAuthenticated, isFocused, isLoading, queryClient, requestedVariant, router]);

  useEffect(() => {
    // E.g. a lost session removes the profile steps while one of them is shown.
    if (isRestoringDraft || isLoading || stepIndex >= 0) return;
    setSkipTour(false);
    setWantsProfile(false);
    setStep('welcome');
  }, [isRestoringDraft, isLoading, stepIndex]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    scrollMetrics.current.offset = 0;
    if (Platform.OS === 'web' && isFocused && !isRestoringDraft && !isLoading && !launching) {
      // React Native Web renders the heading as a focusable DOM element.
      const frame = requestAnimationFrame(() => headingRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [step, isFocused, isRestoringDraft, isLoading, launching]);

  useEffect(() => {
    if (isAuthenticated) return;
    closeSearchModal();
    setScanning(false);
  }, [closeSearchModal, isAuthenticated]);

  // Compared by value: the same profile loaded again must not replace what is being typed.
  const knownProfileId = matchingCurrentUserProfile?.id;
  const knownName = matchingCurrentUserProfile?.name;
  const knownPicture = knownProfileId ? matchingCurrentUserProfile?.picture ?? '' : claims?.picture ?? '';
  const lastKnownPicture = useRef('');
  useEffect(() => {
    if (!isAuthenticated) {
      lastKnownPicture.current = '';
      setProfileName('');
      setProfilePicture(null);
      setSelectedProfileImage(null);
      setOwnPhoto({ image: null, url: null });
      setSelectedAvatar(null);
      sessionEpochRef.current += 1;
      setProfileSaveError(null);
      return;
    }

    const previous = lastKnownPicture.current;
    lastKnownPicture.current = knownPicture;
    const untouched = selectedAvatarRef.current === null;
    // A photo kept offline was uploaded meanwhile: go on with its address instead of the copy.
    const uploaded = isStoredPhoto(previous) && !!knownPicture && !Object.values(DEFAULT_AVATAR_PICTURES).includes(knownPicture);
    setOwnPhoto((current) => untouched || (uploaded && current.url === previous)
      ? { image: current.image, url: knownPicture || null } : current);
    // Another choice that is not saved yet stays.
    setProfilePicture((current) => untouched || (current === previous && selectedAvatarRef.current !== 'none') ? knownPicture : current);
  }, [isAuthenticated, knownPicture, knownProfileId]);

  // On its own, so that a new picture does not replace the name being typed.
  useEffect(() => {
    if (!isAuthenticated) return;
    setProfileName(
      getInitialProfileName(
        knownName || claims?.name || claims?.nickname || claims?.given_name || ''
      )
    );
    setProfileSaveError(null);
  }, [
    claims?.given_name,
    claims?.name,
    claims?.nickname,
    knownName,
    knownProfileId,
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
  }, []);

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
          showMessage('Name fehlt', 'Bitte gib einen Namen ein.');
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

      const pictureChanged = hasNewSelectedImage || hasPictureChange || selectedAvatarRef.current === 'none';
      let uploadedUrl: string | null = null;
      // Kept on this device and sent later, a new photo included.
      const saveForLater = async () => {
        if (!saveProfileForLater) throw new NetworkUnavailableError();
        const photo = uploadedUrl ?? (selectedProfileImage ? await profileImageToDataUri(selectedProfileImage) : null);
        const picture = pictureChanged ? { picture: photo ?? nextPictureFromState } : {};
        await saveProfileForLater({ ...(hasNameChange ? { name: nextName } : {}), ...picture });
        queryClient.setQueryData<ProfileOverviewData>(queryKeys.profileOverview(claims?.sub),
          (overview) => overview ? { ...overview, name: nextName, ...picture } : overview);
        setProfileName(nextName);
        if (photo) {
          setProfilePicture(photo);
          setSelectedProfileImage(null);
          setOwnPhoto({ image: null, url: photo });
        }
        return true;
      };

      setProfileSaveError(null);
      setIsProfileSaving(true);

      try {
        if (!canPerformWrites) return await saveForLater();

        // Entries made offline a moment ago are older and must not arrive after this save.
        await sendPendingProfile?.();
        let nextPicture = nextPictureFromState;

        let uploadedOwnPhoto = false;
        // A photo kept offline and chosen again still has to be uploaded.
        const newPhoto = selectedProfileImage ??
          (pictureChanged && isStoredPhoto(nextPicture) ? storedPhotoToUpload(nextPicture) : null);
        if (newPhoto) {
          const uploadedImage = await uploadProfileImage(accessToken, newPhoto);
          nextPicture = uploadedUrl = uploadedImage.url;
          uploadedOwnPhoto = newPhoto === ownPhoto.image || newPhoto.uri === ownPhoto.url;
        }

        const updatedProfile = await updateCurrentUserProfile(accessToken, {
          name: nextName,
          // An empty picture means "no picture" and a stale one may be gone; only send a real choice.
          ...(pictureChanged ? { picture: nextPicture } : {}),
        });

        const resolvedProfile = {
          id: matchingCurrentUserProfile?.id || claims?.sub || nextName,
          name: updatedProfile.name || nextName,
          picture: updatedProfile.picture ?? nextPicture,
          roles: matchingCurrentUserProfile?.roles,
        };

        setCurrentUserProfile(resolvedProfile, pictureChanged);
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
      } catch (cause) {
        let error = cause;
        if (canPerformWrites && isConnectionError(cause)) {
          // The connection got lost on the way.
          try { return await saveForLater(); } catch (storageError) { error = storageError; }
        }
        if (isNetworkUnavailableError(error)) {
          setProfileSaveError(error.message);
          if (showErrorAlert) {
            showMessage('Offline', error.message);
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
          showMessage('Profil konnte nicht gespeichert werden', message);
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
    ownPhoto,
    saveProfileForLater,
    sendPendingProfile,
    profileName,
    profilePicture,
    queryClient,
    selectedProfileImage,
    setCurrentUserProfile,
  ]);

  const complete = async () => {
    if (hasCompletedOnboarding) return;
    // Keeps the profile steps, which otherwise end with the completion.
    setWantsProfile(true);
    await completeOnboarding();
  };

  const finish = async (destination: keyof typeof destinations) => {
    if (!isAuthenticated) throw new Error('Bitte melde dich erneut an.');
    await complete();
    await clearOnboardingPlanDraft().catch(() => {});
    disableStepBack();
    resetTo(router, destination === 'stamps' ? '/(tabs)' : '/(tabs)/tours');
    // Going back from the planner leads to the tours.
    if (destination === 'planner') router.push({ pathname: '/tours/automatic', params: { onboarding: '1' } });
  };

  const planAsGuest = async () => {
    try {
      // Resumed after signing in from the planned round.
      await saveOnboardingPlanDraft({ variant, style: null });
    } catch {
      // Planning still works if browser storage is unavailable.
    }
    router.push({ pathname: '/tours/automatic', params: { onboarding: '1' } });
  };

  const handleAdvance = async (destination: keyof typeof destinations = nextDestination) => {
    if (busy || actionPending.current) return;
    actionPending.current = true;
    setAdvanceError(null);
    setIsAdvancing(true);
    try {
      if (step === 'welcome') {
        setSkipTour(false);
        setStep('demo');
      } else if (isPlanStep && includeProfile) {
        await enterProfile();
      } else if (isPlanStep) {
        if (guestPlans) await planAsGuest();
        else await finish('planner');
      } else if (step === 'done') {
        await finish(destination);
      } else {
        if ((step === 'name' || step === 'avatar') && !(await handleSaveProfile())) return;
        await enterNextStep();
      }
    } catch (error) {
      setAdvanceError(error instanceof Error ? error.message : 'Bitte versuche es erneut.');
    } finally {
      actionPending.current = false;
      setIsAdvancing(false);
    }
  };

  const enterNextStep = async () => {
    const nextStep = steps[stepIndex + 1];
    // Closing the app on the last page must not start over. If this fails, the button there
    // completes the onboarding.
    if (nextStep === 'done') await complete().catch(() => {});
    if (nextStep) setStep(nextStep);
  };

  const acceptNewsletter = async () => {
    if (busy || actionPending.current) return;
    actionPending.current = true;
    setIsAdvancing(true);
    try {
      if (await newsletter.change(true)) await enterNextStep();
    } finally {
      actionPending.current = false;
      setIsAdvancing(false);
    }
  };

  const enterProfile = async () => {
    // Keep the confirmed tour so a reload during the profile steps resumes it.
    // Without a known account the draft is not stored, so it cannot leak to another one.
    try {
      if (accountId) await saveOnboardingPlanDraft({ variant, style: null }, accountId);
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
    disableStepBack();
    resetTo(router, '/(tabs)');
  };

  // Nothing leads back into a finished onboarding: the arrow is gone and native back leaves it.
  const isFinished = step === 'done' && hasCompletedOnboarding;
  const showsBack = stepIndex > 0 && !isFinished;
  const handleBack = () => {
    if (busy) return;
    if (isFinished) {
      void handleAdvance(hasSavedTour ? 'tours' : 'stamps');
      return;
    }
    const previousStep = steps[stepIndex - 1];
    if (!previousStep) return;
    setAdvanceError(null);
    if (previousStep === 'welcome') setSkipTour(false);
    if (step === 'name' && hasCompletedOnboarding) setWantsProfile(false);
    setStep(previousStep);
  };

  const disableStepBack = useStepBack(stepIndex > 0, handleBack);

  const skipSampleTour = () => {
    if (busy) return;
    setAdvanceError(null);
    setSkipTour(true);
    void clearOnboardingPlanDraft().catch(() => {});
    setStep('name');
  };

  const actionLabel =
    step === 'welcome' ? 'Beispielrunde ansehen' :
    isPlanStep && includeProfile ? 'Weiter zum Profil' :
    isPlanStep ? (guestPlans ? 'Tour planen' : destinations.planner) :
    step === 'done' ? destinations[nextDestination] :
    step === 'location' && locationPermission !== 'granted' ? 'Ohne Standort weiter' :
    step === 'booklet' && !hasImportedStamps ? 'Später erfassen' : 'Weiter';

  const selectAvatar = (id: string) => {
    setSelectedAvatar(id);
    setProfileSaveError(null);
    setSelectedProfileImage(null);
    setProfilePicture(DEFAULT_AVATAR_PICTURES[id] ?? '');
  };

  const currentPictureSource = effectiveProfilePicture
    ? selectedProfileImage ? { uri: selectedProfileImage.uri } : buildAuthenticatedImageSource(effectiveProfilePicture, accessToken, { width: 256 })
    : null;
  const hasOwnPhoto = !!(ownPhoto.image || ownPhoto.url);
  // Default avatars are shown from the bundled module, like the tiles below.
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

  if (launching) return <View style={styles.launch} />;

  if (isRestoringDraft || isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator accessibilityLabel="Deine Runde wird vorbereitet" color={colors.ink('#315b43')} />
      </View>
    );
  }

  return (
    <LinearGradient colors={[colors.fill('#f7f5ef'), colors.fill('#f3efe6'), colors.fill('#f0ebe1')]} style={styles.gradient}>
      <GrainOverlay />
      <StatusBar style={colors.scheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
        <KeyboardAvoidingView style={styles.flow} behavior={Platform.select({ ios: 'padding', android: 'height' })}>
          <View style={styles.navigation}>
            <BackButton disabled={busy} hidden={!showsBack} label="Vorheriger Schritt" onPress={handleBack} />
            <Text maxFontSizeMultiplier={2} style={styles.stepLabel}>{currentStep.label}</Text>
            <View style={styles.navigationSpacer} />
          </View>
          <View accessibilityRole="progressbar"
            aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={Math.max(0, stepIndex) + 1}
            accessibilityValue={{ min: 1, max: steps.length, now: Math.max(0, stepIndex) + 1 }}
            accessibilityLabel="Onboarding-Fortschritt" style={styles.progressRow}>
            {steps.map((id, index) => <View key={id} style={[styles.progressSegment, index <= stepIndex && styles.progressActive]} />)}
          </View>
          <Animated.ScrollView ref={scrollRef} style={[styles.stepScroll, stepMotion]} keyboardShouldPersistTaps="handled" bounces={false}
            contentContainerStyle={styles.flowContent}
            onLayout={(event) => measureScroll({ height: event.nativeEvent.layout.height })}
            onContentSizeChange={(_width, content) => measureScroll({ content })}
            onScroll={(event) => measureScroll({ offset: event.nativeEvent.contentOffset.y })}
            scrollEventThrottle={32}
            showsVerticalScrollIndicator={step === 'newsletter'} testID="onboarding-scroll">
            <View style={step === 'avatar' ? styles.pairedScene : undefined}>
              {step === 'done' ? (
                <Image accessible={false} contentFit="contain" source={require('@/assets/images/buddy/stamp-success-badge.png')} style={styles.doneImage} />
              ) : <OnboardingBuddy
                demo={step === 'demo'}
                stamps={2}
                hero={step === 'welcome'}
                cue={step}
                icon={currentStep.icon}
              />}
              {step === 'avatar' ? (
                <View style={styles.avatarPreview}>
                  {effectiveProfilePicture ? <Image testID="avatar-preview-image" contentFit="cover" source={previewSource} style={styles.previewImage} /> :
                    <Feather name="user" size={28} color={colors.ink('#496850')} />}
                </View>
              ) : null}
            </View>
            <Text
              ref={headingRef} accessibilityRole="header"
              {...(Platform.OS === 'web' ? { tabIndex: -1 } : {})}
              style={[styles.flowTitle, step !== 'welcome' && styles.compactTitle]}>
              {stepTitle}
            </Text>
            {greetsNewAccount ? (
              <View style={styles.signedInNote}>
                <Feather name="check-circle" size={18} color={colors.ink('#2e6b4b')} />
                <Text style={styles.savedNote}>Deine Anmeldung hat geklappt.</Text>
              </View>
            ) : null}
            <Text style={styles.flowCopy}>
              {stepCopy}
            </Text>
            {step === 'welcome' ? <AppearanceTiles /> : null}

            {step === 'demo' ? <View style={styles.inputCard}>
              {[
                { icon: 'map-pin', text: 'Startpunkt wählen' },
                { icon: 'compass', text: 'Wandertyp wählen' },
                { icon: 'bookmark', text: 'Runde ansehen und speichern' },
              ].map((item, index) => (
                <View key={item.text} style={styles.infoRow}>
                  <Feather name={item.icon as 'map-pin'} size={20} color={colors.ink('#315b43')} />
                  <Text style={styles.cardCopy}>{`${index + 1}. ${item.text}`}</Text>
                </View>
              ))}
            </View> : null}
            {step === 'name' && savedGuestTour ? (
              <Text accessibilityLiveRegion="polite" style={styles.savedNote}>
                Deine Runde ist in „Meine Touren“ gespeichert. Richte jetzt noch kurz dein Profil ein.
              </Text>
            ) : null}
            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
            {step === 'name' ? <View style={styles.inputCard}>
              <Text style={styles.inputLabel}>Dein Anzeigename</Text>
              <TextInput accessibilityLabel="Dein Anzeigename" autoCapitalize="words" maxLength={80}
                editable={!busy && canEditProfile} onChangeText={(value) => { setProfileName(value); setProfileSaveError(null); }}
                onSubmitEditing={() => { if (profileName.trim() && canEditProfile) void handleAdvance(); }} returnKeyType="next"
                placeholder="Zum Beispiel Alex" placeholderTextColor={colors.ink('#667260')} style={styles.nameInput} value={profileName} />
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
                    accessibilityState={{ checked: selected, disabled: busy || !canEditProfile }} disabled={busy || !canEditProfile}
                    onPress={() => avatar.id === 'custom' ? selectOwnPhoto(selected) : selectAvatar(avatar.id)} style={[styles.avatarOption, selected && styles.avatarOptionSelected]}>
                    {avatar.source ? <Image accessibilityLabel="" accessible={false} source={avatar.source} contentFit="cover" style={styles.choiceImage} /> :
                      ownPhotoSource ? <Image accessibilityLabel="Dein eigenes Foto" source={ownPhotoSource} contentFit="cover" style={styles.choiceImage} /> :
                      <View style={styles.noneAvatar}><Feather name="camera" size={35} color={colors.ink('#788779')} /></View>}
                    <Text style={[styles.avatarLabel, selected && styles.avatarLabelSelected]}>{avatar.label}</Text>
                    {selected ? <View style={styles.selectionCheck}><Feather name="check" size={14} color={colors.ink('#ffffff')} /></View> : null}
                  </Pressable>;
                })}
              </View>
              <Pressable accessibilityRole="radio" accessibilityLabel="Kein Avatar" aria-checked={selectedAvatar === 'none' || !effectiveProfilePicture}
                accessibilityState={{ checked: selectedAvatar === 'none' || !effectiveProfilePicture, disabled: busy || !canEditProfile }}
                disabled={busy || !canEditProfile} onPress={() => selectAvatar('none')}
                style={[styles.noAvatarButton, (selectedAvatar === 'none' || !effectiveProfilePicture) && styles.avatarOptionSelected]}>
                <Text style={styles.avatarLabel}>Kein Avatar</Text>
                {selectedAvatar === 'none' || !effectiveProfilePicture ? <Feather name="check" size={18} color={colors.ink('#41664a')} /> : null}
              </Pressable>
              <Text style={styles.guidance}>Dein Avatar ist für andere angemeldete Nutzer auffindbar.</Text>
            </> : null}

            {step === 'location' ? <View style={styles.inputCard}>
              <View style={styles.infoRow}><Feather name="compass" size={22} color={colors.ink('#315b43')} /><View style={styles.permissionBody}>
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
                <Text style={styles.guidance}>{canPerformWrites ? '' : 'Die Suche braucht eine Internetverbindung. '}Auch allein beginnt ein gutes Abenteuer. Freunde kannst du jederzeit später hinzufügen.</Text>}
            </View> : null}
            {step === 'newsletter' ? <View style={styles.inputCard}>
              {newsletter.consent?.granted ? <Text accessibilityLiveRegion="polite" style={styles.cardTitle}>Du hast dem Newsletter zugestimmt.</Text> : null}
              {newsletterUnavailable ? (
                <Text accessibilityLiveRegion="polite" style={styles.cardCopy}>Der Newsletter lässt sich gerade nicht laden. Du findest ihn später im Profil unter „Einstellungen“.</Text>
              ) : newsletter.text ? <Text style={styles.consentText}>{newsletter.text}</Text>
                : <ActivityIndicator accessibilityLabel="Der Einwilligungstext wird geladen" color={colors.ink('#315b43')} />}
              {!newsletterUnavailable && newsletter.text ? (
                <Link accessibilityRole="link" href="/legal/privacy" push style={styles.consentLink}>Datenschutzerklärung und Verantwortlicher</Link>
              ) : null}
              {newsletter.saveError ? <Text accessibilityRole="alert" style={styles.errorText}>{newsletter.saveError}</Text> : null}
              {newsletter.saveError && !newsletter.consent ? <Text style={styles.inputHint}>Du findest sie im Profil unter „Einstellungen“.</Text> : null}
            </View> : null}
            {step === 'booklet' ? <View style={styles.inputCard}>
              <View style={styles.infoRow}><Feather name="book-open" size={22} color={colors.ink('#315b43')} /><View style={styles.permissionBody}>
                <Text style={styles.cardTitle}>Wanderpass zur Hand?</Text><Text style={styles.cardCopy}>Fotografiere die Seiten, Buddy erkennt deine Stempel und du bestätigst sie.</Text>
              </View></View>
              <ActionButton disabled={busy || !canPerformWrites} label="Stempelheft per Kamera erfassen"
                onPress={() => setScanning(true)} variant="secondary" />
              <Text style={styles.inputHint}>{canPerformWrites ? '' : 'Das Erfassen braucht eine Internetverbindung. '}Kein Problem, wenn nicht: Den Import kannst du jederzeit später im Profil oder in der Stempelliste nachholen.</Text>
            </View> : null}
            {step === 'booklet' ? <EmperorProfileExample /> : null}
            {step === 'visits' ? <VisitResetExample /> : null}
            {isAuthenticated && isPlanStep && !includeProfile ? <View style={styles.inputCard}>
              <Text style={styles.cardTitle}>Schon Stempel gesammelt?</Text>
              <Text style={styles.cardCopy}>Übernimm sie aus deinem Wanderpass. Das geht auch später im Profil{canPerformWrites ? '' : ', sobald du wieder online bist'}.</Text>
              <ActionButton disabled={busy || !canPerformWrites} label="Stempelheft per Kamera erfassen" onPress={() => setScanning(true)} variant="secondary" />
            </View> : null}
            {profileSaveError && isProfileStep ? <Text accessibilityRole="alert" style={styles.errorText}>{profileSaveError}</Text> : null}
            {step === 'welcome' ? <LegalLinks showAccount={false} /> : null}
          </Animated.ScrollView>
          {/* The friend search brings its own "Weiter"; a second one must not shine through behind it. */}
          <View style={[styles.flowDock, friendSearch.isSearchModalVisible && styles.flowDockHidden]}>
            <WideFill color={colors.fill('#f3efe6')} />
            {planningOffline && !guestPlans && !completionNeedsConnection ? <Text style={styles.footerNote}>{plannerHint}</Text> : null}
            {answersNewsletter ? (
              // Equal on purpose: consent must not be nudged, so neither answer is the green main action.
              <View style={styles.answers}>
                <ActionButton disabled={busy || !newsletter.consent || !wordingSeen} label={newsletter.isSaving ? 'Wird gespeichert…' : 'Ja, zustimmen'}
                  onPress={() => void acceptNewsletter()} style={styles.answer} />
                <ActionButton disabled={busy} label="Nein, danke" onPress={() => void handleAdvance()} style={styles.answer} />
              </View>
            ) : guestPlans && planningOffline ? (
              // Nothing to plan without a connection, so looking around becomes the main action.
              <>
                <ActionButton disabled={busy} label="Ohne Konto stöbern" onPress={() => void browseWithoutAccount()}
                  variant="primary" style={styles.bottomButton} />
                <ActionButton accessibilityHint={plannerHint} disabled label="Tour planen" />
                <Text style={styles.footerNote}>{plannerHint}</Text>
              </>
            ) : <ActionButton
              accessibilityHint={planningOffline ? plannerHint : completionHint}
              disabled={busy || planningOffline || completionNeedsConnection ||
                (step === 'name' && !profileName.trim()) ||
                locationPermission === 'checking'}
              label={isAdvancing ? 'Wird vorbereitet…' : actionLabel}
              onPress={() => void handleAdvance()} variant="primary" style={styles.bottomButton}
            />}
            {includeProfile && (step === 'welcome' || step === 'demo') ? (
              <>
                <ActionButton disabled={busy} label="Beispielrunde überspringen" onPress={skipSampleTour} />
                <Text style={styles.footerNote}>Eine Runde planen kannst du jederzeit später unter Touren.</Text>
              </>
            ) : step === 'done' && plansNext && !plansLater ? (
              <>
                <ActionButton accessibilityHint={completionHint} disabled={busy || completionNeedsConnection} label="Tour überspringen" onPress={() => void handleAdvance('stamps')} />
                <Text style={styles.footerNote}>Eine Runde planen kannst du jederzeit später unter Touren.</Text>
              </>
            ) : step === 'done' ? (
              <>
                <ActionButton accessibilityHint={plannerHint} disabled={busy || plannerLocked || completionNeedsConnection}
                  label={plansLater ? destinations.planner : hasSavedTour ? 'Weitere Runde planen' : 'Runde planen'} onPress={() => void handleAdvance('planner')} />
                {plannerLocked && !completionNeedsConnection ? <Text style={styles.footerNote}>{plannerHint}</Text> : null}
              </>
            ) : isPlanStep && isAuthenticated && !includeProfile ? (
              <ActionButton
                disabled={busy || !canEditProfile}
                label="Profil zuerst einrichten" onPress={() => void openOptionalProfile()}
              />
            ) : !isAuthenticated && (step === 'welcome' || (guestPlans && !planningOffline)) ? (
              <ActionButton disabled={busy} label="Ohne Konto stöbern" onPress={() => void browseWithoutAccount()} />
            ) : null}
            {guestPlans && !planningOffline ? (
              <Text style={styles.footerNote}>Planen geht ohne Konto. Zum Speichern deiner Tour meldest du dich danach an.</Text>
            ) : null}
            {answersNewsletter && newsletter.text && wordingSeen === false ? (
              <Text style={styles.footerNote}>Zum Zustimmen lies bitte den Text bis zum Ende.</Text>
            ) : null}
            {(step === 'name' || step === 'avatar') && !canPerformWrites ? (
              <Text style={styles.footerNote}>{canEditProfile
                ? 'Du bist offline. Wir merken uns deine Angaben und übertragen sie später.'
                : 'Name und Avatar kannst du nur mit einer Verbindung ändern.'}</Text>
            ) : null}
            {advanceError ? <Text accessibilityRole="alert" style={styles.errorText}>{advanceError}</Text> : null}
            {completionHint ? <Text style={styles.footerNote}>{completionHint}</Text> : null}
          </View>
        </KeyboardAvoidingView>

        {scanning && <BookletScanner onClose={() => setScanning(false)} onSaved={() => setHasImportedStamps(true)} />}
        <FriendSearchModal search={friendSearch} hint="Profile kannst du nach dem Onboarding in der Freunde-Ansicht öffnen."
          onContinue={() => { if (busy) return; closeSearchModal(); void handleAdvance(); }} />
      </SafeAreaView>
    </LinearGradient>
  );
}

const useStyles = themedStyles((colors) => ({
  launch: { flex: 1, backgroundColor: LaunchBackground },
  loading: { flex: 1, justifyContent: 'center', backgroundColor: colors.fill('#f7f5ef') },
  stepScroll: { flex: 1, minHeight: 0 },
  noAvatarButton: { minHeight: 52, borderWidth: 2, borderColor: colors.line('#e1e4d8'), borderRadius: 18, backgroundColor: colors.fill('#e8dfcf'), padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  flow: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  navigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 12 },
  stepLabel: { flex: 1, textAlign: 'center', color: colors.ink('#315b43'), fontWeight: '600', fontSize: 14 },
  navigationSpacer: { width: 48 },
  progressRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 28, marginTop: 18 },
  progressSegment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.fill('#dce1d4') },
  progressActive: { backgroundColor: colors.fill('#41664a') },
  flowContent: { paddingHorizontal: 28, paddingTop: 20, paddingBottom: 24, gap: 16 },
  compactTitle: { fontSize: 28, lineHeight: 34 },
  pairedScene: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 27 },
  avatarPreview: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.fill('#e4e9d9'), alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.line('#ffffff') },
  doneImage: { height: 200, marginTop: 24 },
  previewImage: { width: '100%', height: '100%', borderRadius: 32 },
  flowTitle: { fontFamily: Fonts.serif, color: colors.ink('#21382b'), fontSize: 32, lineHeight: 39, textAlign: 'center' },
  flowCopy: { color: colors.ink('#4d604f'), fontSize: 15, lineHeight: 23, textAlign: 'center', marginBottom: 6 },
  guidance: { color: colors.app.textMuted, fontSize: 13, lineHeight: 20, textAlign: 'center' },
  inputCard: { padding: 20, backgroundColor: colors.fill('#ffffffcc'), borderRadius: 24, gap: 16 },
  inputLabel: { color: colors.ink('#36503c'), fontSize: 13, fontWeight: '600' },
  nameInput: { color: colors.ink('#21382b'), backgroundColor: colors.fill('#f4f6ed'), borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 16, padding: 16, fontSize: 20, minHeight: 58 },
  inputHint: { color: colors.app.textMuted, fontSize: 12, lineHeight: 18 },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  avatarOption: { width: '47%', borderWidth: 2, borderColor: colors.line('#e1e4d8'), borderRadius: 24, padding: 12, alignItems: 'center', gap: 8, backgroundColor: colors.fill('#ffffff99') },
  avatarOptionSelected: { borderColor: colors.line('#41664a'), backgroundColor: colors.fill('#e7edde') },
  choiceImage: { width: 82, height: 82, borderRadius: 41 },
  noneAvatar: { width: 82, height: 82, borderRadius: 41, backgroundColor: colors.fill('#ebeee5'), alignItems: 'center', justifyContent: 'center' },
  avatarLabel: { color: colors.app.textMuted, fontSize: 14 },
  avatarLabelSelected: { color: colors.ink('#315b43'), fontWeight: '700' },
  selectionCheck: { position: 'absolute', top: 10, right: 10, backgroundColor: colors.fill('#41664a'), width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  infoRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  flowDock: { flexShrink: 0, paddingHorizontal: 28, paddingTop: 12, paddingBottom: 16, gap: 10, backgroundColor: colors.fill('#f3efe6') },
  flowDockHidden: { opacity: 0 },
  gradient: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  cardTitle: {
    color: colors.ink('#263127'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  signedInNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  savedNote: {
    color: colors.ink('#2e6b4b'),
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  cardCopy: {
    color: colors.app.textMuted,
    fontSize: 14,
    lineHeight: 21,
  },
  consentText: { color: colors.ink('#21382b'), fontSize: 15, lineHeight: 23 },
  consentLink: { color: colors.buddy.link, fontSize: 14, lineHeight: 21, textDecorationLine: 'underline', paddingVertical: 8 },
  answers: { flexDirection: 'row', gap: 12 },
  answer: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 58, borderRadius: 22 },
  errorText: {
    color: colors.ink('#8a2d1f'),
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
    backgroundColor: colors.fill('#397b52'),
  },
  actionButtonSecondary: {
    backgroundColor: colors.fill('#e8dfcf'),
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
    color: colors.ink('#f5f3ee'),
  },
  actionButtonLabelSecondary: {
    color: colors.ink('#374337'),
  },
  permissionBody: {
    flex: 1,
    gap: 4,
  },
  sentRequestsBox: {
    marginTop: 6,
    backgroundColor: colors.fill('#f8f6f1'),
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  sentRequestsTitle: {
    color: colors.ink('#263127'),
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
    color: colors.ink('#4d604f'),
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
}));
