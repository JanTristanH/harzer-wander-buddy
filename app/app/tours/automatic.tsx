import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { useIsFocused } from 'expo-router/react-navigation';
import { IconSwap } from '@/components/ui/feedback';
import { useStepMotion } from '@/components/ui/motion';
import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Animated,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
  type TextInputInstance,
  type ViewInstance,
} from 'react-native';
import { WideFill } from '@/components/wide-fill';
import { SafeAreaView } from '@/components/safe-area';
import { useStepBack } from '@/hooks/use-step-back';
import { useKeyboardHeight } from '@/components/keyboard-viewport';
import { ParkingMap } from '@/components/parking-map';
import { StartPinPicker } from '@/components/start-pin-picker';
import { StepSlider } from '@/components/step-slider';
import { TimeDial } from '@/components/time-dial';
import { discardGuestRound, SuggestionResults, type GuestSignIn } from '@/components/suggestion-results';
import { BuddyLoading } from '@/components/buddy-loading';
import { GroupSelector } from '@/components/group-selector';
import { FriendAvatar } from '@/components/friends-list';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import {
  PlannerButton,
  PlannerStepper,
  usePlannerStyles,
  usePlannerColors,
} from '@/components/tour-planner-ui';
import type { PointOfInterest } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useHikingGroup } from '@/lib/hiking-group';
import { HikingStyleChoices } from '@/components/onboarding-plan';
import { hikingStyleIds, hikingStyles, type HikingStyle } from '@/lib/onboarding-plan';
import { buildParkingSuggestions, describeParkingLocation, filterParkingSuggestions, parkingLabel } from '@/lib/parking-suggestions';
import { usePointsOfInterestQuery } from '@/lib/queries';
import { resetTo } from '@/lib/reset-navigation';
import { START_PIN_NAME } from '@/lib/start-pin';
import { DISTANCE_STEPS_KM, formatDistanceStep, formatStampStep, STAMP_STEPS } from '@/lib/step-slider';
import { validateTimeBudget } from '@/lib/tour-automation';
import { useTourSuggestions } from '@/lib/tour-suggestions';
import { BackButton, BuddyBackdrop } from '@/components/page-shell';
import { ThemeSwitch } from '@/components/ui/theme-switch';

type Coordinate = { latitude: number; longitude: number };
type Start = Coordinate & { name: string };

const NO_POINTS: PointOfInterest[] = [];
const PARKING_SUGGESTION_COUNT = 8;
const KNOWN_POSITION_TIMEOUT_MS = 1500;

/** The position if access was granted before; never opens a system prompt. */
async function readKnownPosition(): Promise<Coordinate | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const position = await Location.getLastKnownPositionAsync({ maxAge: 60 * 60 * 1000 })
      ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false });
    return { latitude: position.coords.latitude, longitude: position.coords.longitude };
  } catch {
    return null;
  }
}

export default function AutomaticTourScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const ui = usePlannerStyles();
  const { confirmedOffline } = useSteadyConnectivity();
  const router = useRouter();
  const { onboarding, resume, autosave } = useLocalSearchParams<{ onboarding?: string; resume?: string; autosave?: string }>();
  const { isAuthenticated, canPerformWrites, isOffline, hasCompletedOnboarding, authError } = useAuth();
  // The onboarding plans a solo round from a hiking style instead of the time dial
  // and skips the options and the group question; guests may plan there too, saving needs an account.
  const fromOnboarding = onboarding === '1';
  const guest = !isAuthenticated && fromOnboarding;
  const { suggestions, generation } = useTourSuggestions();
  const stepLabels = fromOnboarding
    ? ['Start', 'Wandertyp', 'Vorschläge']
    : ['Start', 'Zeit', 'Optionen', 'Für wen', 'Vorschläge'];
  const resultStep = stepLabels.length;
  const groupStep = resultStep - 1;
  const leave = (href: Href) => {
    disableStepBack();
    resetTo(router, href);
  };
  // New accounts set up their profile afterwards. Any saved proposal counts, not only the shown one.
  const continueOnboarding = fromOnboarding && isAuthenticated && !hasCompletedOnboarding
    ? () => leave({ pathname: '/onboarding', params: {
        profile: Object.keys(suggestions?.savedTourIds ?? {}).length ? 'saved' : '1',
      } })
    : undefined;
  const closePlanner = () => {
    // Guests return to the sample round they came from.
    if (guest) {
      disableStepBack();
      if (router.canGoBack()) router.back(); else router.replace('/onboarding');
    }
    else if (continueOnboarding) continueOnboarding();
    else if (fromOnboarding || !router.canGoBack()) leave('/(tabs)/tours');
    else router.back();
  };
  const planner = usePlannerColors();
  const group = useHikingGroup();
  const { data: points = NO_POINTS, isPending: pointsPending } =
    usePointsOfInterestQuery();
  const focused = useIsFocused();
  const [planning, setPlanning] = useState<'idle' | 'pending' | 'ready'>('idle');
  const busy = generation.isPending || planning !== 'idle';
  const plannedAs = React.useRef(isAuthenticated);
  useEffect(() => {
    // A sign-in or sign-out ends a running calculation of the previous session.
    if (!focused || plannedAs.current !== isAuthenticated) setPlanning('idle');
    plannedAs.current = isAuthenticated;
  }, [focused, isAuthenticated]);
  const [providerStarted, setProviderStarted] = useState<GuestSignIn | null>(null);
  // Failed after the suggestions were cleared: the sign-in page shows the error and allows a retry.
  const signInFailed = !isAuthenticated && !!authError && !suggestions?.results.length;
  useEffect(() => {
    if (!providerStarted || !(isAuthenticated || signInFailed)) return;
    // A skipped round is dropped only once the sign-in worked.
    const ready = isAuthenticated && providerStarted === 'skip' ? discardGuestRound() : Promise.resolve();
    // The sign-in page continues to the onboarding, which saves a kept round.
    // An OAuth callback on top of this screen already leads there.
    void ready.finally(() => { if (focused) router.replace('/login'); });
  }, [focused, isAuthenticated, providerStarted, router, signInFailed]);

  // Returning from the sign-in shows the round planned as a guest again.
  const [step, setStep] = useState(() => resume === '1' && suggestions?.results.length ? resultStep : 1);
  const disableStepBack = useStepBack(fromOnboarding && (step > 1 || busy || !!continueOnboarding), () => {
    if (busy) setPlanning('idle');
    else if (step > 1) setStep(step - 1);
    else closePlanner();
  });
  const scrollRef = React.useRef<ScrollViewInstance>(null);
  const contentRef = React.useRef<ViewInstance>(null);
  const searchRef = React.useRef<TextInputInstance>(null);
  const keyboardOpen = useKeyboardHeight() > 0;
  const { height: windowHeight } = useWindowDimensions();
  // The platforms reveal the focused search themselves at best, but not the suggestions below it.
  const revealSearch = () => {
    if (Platform.OS !== 'web' && !keyboardOpen && !Keyboard.isVisible()) return;
    if (!contentRef.current || !searchRef.current?.isFocused()) return;
    searchRef.current.measureLayout(contentRef.current, (_, y) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    });
  };
  const stepMotion = useStepMotion(step);
  // All steps share one scroll view; each one starts at its heading.
  useEffect(() => { scrollRef.current?.scrollTo({ y: 0, animated: false }); }, [step]);
  // A resumed guest round keeps its parameters for going back and planning again.
  const resumed = step === resultStep ? suggestions?.parameters : undefined;
  const [minutes, setMinutes] = useState(() =>
    String(resumed ? Math.round(resumed.maxDuration / 60) : 60));
  // The hiking style of a resumed onboarding round is the one matching its parameters.
  const [style, setStyle] = useState<HikingStyle | null>(() => resumed
    ? hikingStyleIds.find((id) => hikingStyles[id].minutes * 60 === resumed.maxDuration
      && hikingStyles[id].minStamps === resumed.minStampCount) ?? null
    : null);
  const chooseStyle = (next: HikingStyle) => {
    setStyle(next);
    setMinutes(String(hikingStyles[next].minutes));
    setMinStamps(hikingStyles[next].minStamps);
  };
  const [customTime, setCustomTime] = useState(false);
  const [start, setStart] = useState<Start | null>(() => resumed
    ? { latitude: Number(resumed.latitudeStart), longitude: Number(resumed.longitudeStart), name: 'Dein gewählter Startpunkt' }
    : null);
  const [startSearch, setStartSearch] = useState('');
  const [parkingOpen, setParkingOpen] = useState(false);
  const [parkingMapOpen, setParkingMapOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [knownPosition, setKnownPosition] = useState<Coordinate | null>(null);
  const [readingPosition, setReadingPosition] = useState(false);
  const positionRequested = React.useRef(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [audience, setAudience] = useState<'solo' | 'group' | null>(fromOnboarding ? 'solo' : null);
  const [groupMode, setGroupMode] = useState<'missing_all' | 'missing_any'>(
    'missing_any'
  );
  const [maxKm, setMaxKm] = useState(resumed ? resumed.maxDistance / 1000 : 20);
  const [minStamps, setMinStamps] = useState<number>(resumed?.minStampCount ?? 1);
  const [allowDrive, setAllowDrive] = useState(false);
  const [index, setIndex] = useState(() => (step === resultStep && suggestions?.resumeIndex) || 0);
  // Read the active group when the group step is first entered, after friend loading.
  // An explicit solo selection stays solo even if the global group changes.
  useEffect(() => {
    if (!fromOnboarding && step === groupStep && audience === null && !group.isLoading)
      setAudience(group.selectedFriendIds.length ? 'group' : 'solo');
  }, [audience, fromOnboarding, group.isLoading, group.selectedFriendIds.length, groupStep, step]);

  const validBudget = validateTimeBudget(minutes);
  const showParking = parkingOpen || startSearch.trim().length > 0;
  const needsParking = showParking || parkingMapOpen;
  const allParking = React.useMemo(
    // List and map stay hidden until the position is known or given up.
    () => needsParking && !readingPosition ? buildParkingSuggestions(points, knownPosition) : [],
    [knownPosition, needsParking, points, readingPosition]
  );
  const matchingParking = filterParkingSuggestions(allParking, startSearch);
  const parkingLoading = (pointsPending && !isOffline) || readingPosition;
  const parking = parkingLoading ? [] : matchingParking.slice(0, PARKING_SUGGESTION_COUNT);
  const findKnownPosition = () => {
    // Asked once, whether the list or the map opens first.
    if (positionRequested.current) return;
    positionRequested.current = true;
    setReadingPosition(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A late position is dropped: the list must not reorder under the finger.
    void Promise.race([
      readKnownPosition(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), KNOWN_POSITION_TIMEOUT_MS); }),
    ]).then((position) => {
      clearTimeout(timer);
      // "Meinen Standort verwenden" may have found a fresher one meanwhile.
      setKnownPosition((current) => current ?? position);
      setReadingPosition(false);
    });
  };
  const openParking = () => {
    findKnownPosition();
    setParkingOpen(true);
  };
  const toggleParkingMap = () => {
    Keyboard.dismiss();
    findKnownPosition();
    setParkingMapOpen(!parkingMapOpen);
  };
  const chooseStart = (next: Start) => {
    setStart(next);
    setStartSearch('');
    setParkingOpen(false);
    setParkingMapOpen(false);
    setPinOpen(false);
    // Choosing a start is the whole step.
    setStep(2);
  };
  const locate = async () => {
    setLocating(true);
    setLocationError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationError(
          'Standortzugriff ist ausgeschaltet. Du kannst stattdessen einen Parkplatz suchen.'
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setKnownPosition(position.coords);
      chooseStart({ ...position.coords, name: 'Mein Standort' });
    } catch {
      setLocationError(
        'Dein Standort konnte nicht ermittelt werden. Versuche es erneut oder suche einen Parkplatz.'
      );
    } finally {
      setLocating(false);
    }
  };
  // canPerformWrites also drops during brief outages. Keep the UI steady while
  // the mutation independently enforces the current connection and session.
  const calculationDisabled = confirmedOffline || (!guest && !isOffline && !canPerformWrites);
  const generate = async (ensure = false) => {
    if (
      calculationDisabled ||
      busy ||
      !start ||
      !validBudget ||
      (fromOnboarding && !style) ||
      audience === null ||
      (audience === 'group' && group.selectedFriendIds.length === 0)
    )
      return;
    try {
      setProviderStarted(null);
      setPlanning('pending');
      await generation.mutateAsync({
        maxDepth: 24,
        maxDuration: Number(minutes) * 60,
        maxDistance: Math.round(maxKm * 1000),
        minStampCount: minStamps,
        allowDriveInRoute: !guest && allowDrive,
        latitudeStart: String(start.latitude),
        longitudeStart: String(start.longitude),
        groupFilterStampings:
          audience === 'group' ? group.selectedFriendIds.join(',') : '',
        groupMode,
        // Onboarding always promises a round; the planner offers it as a second try.
        ensureResult: fromOnboarding || ensure,
      });
      // A dismissed planner must not reopen when its request resolves.
      setPlanning(current => current === 'pending' ? 'ready' : current);
    } catch {
      setPlanning('idle');
      /* The error is rendered next to the action; parameters stay intact. */
    }
  };
  const bodyStyle = { color: planner.secondary };
  const panel = { backgroundColor: planner.surface, borderColor: planner.border };
  // The relaxed search came back empty too, so repeating it cannot help.
  const relaxedEmpty = !!suggestions?.parameters.ensureResult && !suggestions.results.length;
  const emptyText = fromOnboarding
    ? 'Für diesen Wandertyp wurde keine passende Runde gefunden. Wähle einen anderen Wandertyp oder Startpunkt.'
    : relaxedEmpty
      ? 'Auch mit gelockerten Kriterien wurde keine Runde gefunden. Ändere den Startpunkt oder die Zeit.'
      : 'Für diese Einstellungen wurde keine passende Runde gefunden. Die Suche kann schrittweise gelockert werden, um trotzdem eine Runde vorzuschlagen.';
  const planError = (
    <Text accessibilityRole="alert" style={styles.error}>
      Die Vorschläge konnten nicht berechnet werden. Bitte versuche es erneut. Deine Einstellungen bleiben erhalten.
    </Text>
  );
  const planStatus = (
    <>
      {fromOnboarding && !style ? null : (
        <Text style={[styles.note, bodyStyle]}>{`${fromOnboarding && style ? hikingStyles[style].title : `${minutes} Min.`} · ${start?.name ?? ''}${audience === 'group' ? ` · ${group.selectedFriendIds.length + 1} in der Gruppe` : ' · Nur du'}`}</Text>
      )}
      {generation.error ? planError : null}
      {busy ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <ActivityIndicator color={planner.accent} />
          <Text style={[styles.body, bodyStyle]}>Passende Stempel und Rückwege werden geprüft …</Text>
        </View>
      ) : null}
    </>
  );
  if (!isAuthenticated && !guest)
    return (
      <SignInRequiredScreen
        fallbackHref="/(tabs)/tours"
        showBack
        title="Deine nächste Stempelrunde"
        body="Melde dich an, um passende Touren für dich oder deine Wandergruppe zu finden."
        onSignIn={() => router.push('/login' as never)}
      />
    );

  // Signing in clears the guest's suggestions before the kept round is adopted.
  if (providerStarted && (isAuthenticated || !suggestions?.results.length))
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: planner.background, justifyContent: 'center' }]}>
        <BuddyBackdrop />
        <ActivityIndicator accessibilityLabel="Anmeldung wird abgeschlossen" color={planner.accent} />
      </SafeAreaView>
    );

  // A relaxed retry starts on this step: let the loading screen finish before it unmounts.
  if (step === resultStep && planning === 'idle' && suggestions?.results.length) return <Animated.View style={[{ flex: 1 }, stepMotion]}><SuggestionResults suggestions={suggestions} index={index} onSelect={setIndex} onBack={() => setStep(resultStep - 1)} onParameters={() => setStep(2)} fromOnboarding={fromOnboarding} providerStarted={providerStarted} onProviderStarted={setProviderStarted} autoSave={autosave === '1' && resume === '1'} onLeave={leave} onFinish={continueOnboarding} /></Animated.View>;
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: planner.background }]}>
      <BuddyBackdrop />
      {focused && planning !== 'idle' && (
        <BuddyLoading
          ready={planning === 'ready'}
          // New hikers get their first round as soon as it is found.
          waitForLoop={!fromOnboarding}
          onCancel={() => setPlanning('idle')}
          onFinish={() => {
            setPlanning('idle');
            setIndex(0);
            setStep(resultStep);
          }}
        />
      )}
      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.select({ ios: 'padding', android: 'height' })}>
        <View style={styles.container}>
          <View style={styles.nav}>
            <BackButton
              disabled={busy}
              label={step > 1 ? 'Vorheriger Schritt' : guest ? 'Zurück zur Beispielrunde' : 'Zurück zu Touren'}
              onPress={() => (step > 1 ? setStep(step - 1) : closePlanner())}
            />
            <Text style={[styles.premium, { color: planner.secondary }]}>
              <MaterialIcons name="auto-awesome" size={14} /> TOURENAUTOMATIK
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tourenautomatik schließen"
              onPress={closePlanner}
              style={ui.iconButton}>
              <Feather name="x" size={22} color={planner.text} />
            </Pressable>
          </View>
          <PlannerStepper
            labels={stepLabels}
            step={step}
            onStepPress={busy ? undefined : setStep}
          />
          {step === resultStep && (
            <Animated.View style={[{ padding: 24, gap: 16 }, stepMotion]}>
              <Text style={{ color: planner.text }}>{emptyText}</Text>
              {generation.error ? planError : null}
              {fromOnboarding ? (
                <PlannerButton title="Anderen Wandertyp wählen" onPress={() => setStep(2)} />
              ) : (
                <>
                  {relaxedEmpty ? null : (
                    <PlannerButton
                      title="Trotzdem etwas vorschlagen"
                      loading={busy}
                      accessibilityHint={confirmedOffline ? 'Nur mit Internetverbindung' : undefined}
                      disabled={busy || calculationDisabled}
                      onPress={() => void generate(true)}
                    />
                  )}
                  <PlannerButton title="Parameter ändern" secondary={!relaxedEmpty} onPress={() => setStep(2)} />
                </>
              )}
            </Animated.View>
          )}
          <Animated.ScrollView style={stepMotion}
            ref={scrollRef}
            onLayout={revealSearch}
            // Suggestions grow below the search field, behind the footer and keyboard.
            onContentSizeChange={revealSearch}
            // A short result list still has to scroll up to its place above the keyboard.
            contentContainerStyle={[styles.scroll, step === 1 && keyboardOpen && { paddingBottom: windowHeight / 2 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {step === 1 ? (
              <View ref={contentRef} style={styles.content}>
                <Text style={[styles.heading, { color: planner.text }]}>
                  Wo startest du?
                </Text>
                <Text style={[styles.body, bodyStyle]}>
                  Wähle deinen Standort, einen Parkplatz oder eine Stelle auf der Karte. Dort oder am nächsten passenden Parkplatz beginnt und endet deine Runde.
                </Text>
                <View style={[styles.panel, panel]}>
                  <Text style={[styles.label, { color: planner.text }]}>
                    Startpunkt
                  </Text>
                  {start ? (
                    <View style={styles.row}>
                      <Feather name="map-pin" color={planner.accent} size={20} />
                      <Text
                        style={[styles.body, { color: planner.text, flex: 1 }]}>
                        {start.name}
                      </Text>
                      <Feather
                        name="check-circle"
                        color={planner.accent}
                        size={20}
                      />
                    </View>
                  ) : null}
                  <PlannerButton
                    title={
                      locating
                        ? 'Standort wird ermittelt …'
                        : 'Meinen Standort verwenden'
                    }
                    onPress={() => void locate()}
                    disabled={locating}
                    secondary
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={parkingMapOpen ? 'Karte ausblenden' : 'Parkplätze auf der Karte zeigen'}
                    accessibilityState={{ expanded: parkingMapOpen }}
                    onPress={toggleParkingMap}
                    style={styles.mapToggle}>
                    <Feather name="map" size={18} color={planner.accent} />
                    <Text style={[styles.body, { color: planner.accent }]}>
                      {parkingMapOpen ? 'Karte ausblenden' : 'Parkplätze auf der Karte zeigen'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      Keyboard.dismiss();
                      setPinOpen(true);
                    }}
                    style={styles.mapToggle}>
                    <Feather name="map-pin" size={18} color={planner.accent} />
                    <Text style={[styles.body, { color: planner.accent, flexShrink: 1 }]}>
                      {start?.name === START_PIN_NAME ? 'Stecknadel verschieben' : 'Stecknadel auf der Karte setzen'}
                    </Text>
                  </Pressable>
                  {pinOpen && focused ? (
                    <StartPinPicker
                      isOffline={isOffline}
                      note="Deine Runde beginnt dann an einem passenden Parkplatz in der Nähe."
                      onChoosePin={(coordinate) => chooseStart({ ...coordinate, name: START_PIN_NAME })}
                      onChoosePlace={({ name, latitude, longitude }) => chooseStart({ name, latitude, longitude })}
                      onClose={() => setPinOpen(false)}
                      pin={start?.name === START_PIN_NAME ? start : null}
                    />
                  ) : null}
                  {parkingMapOpen && focused && !parkingLoading && allParking.length ? (
                    <ParkingMap
                      suggestions={allParking}
                      points={points}
                      isOffline={isOffline}
                      onChoose={({ name, latitude, longitude }) => chooseStart({ name, latitude, longitude })}
                    />
                  ) : null}
                  <TextInput
                    ref={searchRef}
                    accessibilityLabel="Parkplatz suchen"
                    placeholder="Oder Parkplatz suchen"
                    placeholderTextColor={planner.secondary}
                    value={startSearch}
                    onChangeText={setStartSearch}
                    onFocus={openParking}
                    style={[
                      styles.input,
                      { borderColor: planner.inputBorder, color: planner.text },
                    ]}
                  />
                  {parking.length && showParking ? (
                    <Text accessibilityRole="header" style={[styles.note, bodyStyle]}>
                      {knownPosition ? 'Parkplätze nach Entfernung' : 'Parkplätze nach Stempelnummer'}
                    </Text>
                  ) : null}
                  {showParking && parking.map((suggestion) => (
                    <Pressable
                      key={suggestion.point.ID}
                      accessibilityRole="button"
                      accessibilityLabel={parkingLabel(suggestion)}
                      onPress={() => chooseStart({
                        name: suggestion.point.name,
                        latitude: suggestion.point.latitude,
                        longitude: suggestion.point.longitude,
                      })}
                      style={styles.parkingRow}>
                      <Feather name="map-pin" size={18} color={planner.accent} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.body, { color: planner.text }]}>
                          {suggestion.point.name}
                        </Text>
                        <Text style={[styles.note, bodyStyle]}>
                          {describeParkingLocation(suggestion)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                  {needsParking && (parkingLoading || !parking.length || (showParking && matchingParking.length !== parking.length)) ? (
                    <Text accessibilityLiveRegion="polite" style={[styles.note, bodyStyle]}>
                      {parkingLoading
                        ? 'Parkplätze werden geladen …'
                        : parking.length
                          ? 'Weitere Parkplätze findest du über den Namen oder die Stempelnummer.'
                          : allParking.length
                            ? 'Kein Parkplatz gefunden. Ändere die Suche oder verwende deinen Standort.'
                            : 'Parkplätze sind gerade nicht verfügbar. Verwende stattdessen deinen Standort.'}
                    </Text>
                  ) : null}
                  {locationError ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {locationError}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
            {step === 2 && !fromOnboarding ? (
              <View style={styles.content}>
                <Text style={[styles.heading, { color: planner.text }]}>
                  Wie viel Zeit hast du?
                </Text>
                <Text style={[styles.body, bodyStyle]}>
                  Wir finden neue Stempel auf deinem Weg.
                </Text>
                <View style={styles.clockWrap}>
                  <TimeDial minutes={minutes} onInteract={() => setCustomTime(true)} onChange={setMinutes} />
                </View>
                <View style={styles.timeOptions}>
                  {[60, 120, 180].map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: !customTime && minutes === String(value),
                      }}
                      onPress={() => {
                        setMinutes(String(value));
                        setCustomTime(false);
                      }}
                      style={[
                        styles.timeChip,
                        {
                          backgroundColor:
                            !customTime && minutes === String(value)
                              ? planner.button
                              : planner.surface,
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 15,
                          color:
                            !customTime && minutes === String(value)
                              ? colors.ink('#ffffff')
                              : planner.text,
                        }}>
                        {value / 60} Std.
                      </Text>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: customTime }}
                    onPress={() => setCustomTime(true)}
                    style={[
                      styles.timeChip,
                      {
                        backgroundColor: customTime
                          ? planner.button
                          : planner.surface,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 15,
                        color: customTime ? colors.ink('#ffffff') : planner.text,
                      }}>
                      Eigene
                    </Text>
                  </Pressable>
                </View>
                <Text style={[styles.note, bodyStyle]}>
                  {allowDrive
                    ? 'Zeit ab Startpunkt mit Rückweg und Fahrten zwischen Parkplätzen.'
                    : 'Wanderzeit ab Startpunkt, inklusive Rückweg.'}{' '}
                  Anreise und Pausen bitte zusätzlich einplanen.
                </Text>
              </View>
            ) : null}
            {step === 3 && !fromOnboarding ? (
              <View style={styles.content}>
                <Text style={[styles.heading, { color: planner.text }]}>
                  Noch Wünsche an die Runde?
                </Text>
                <Text style={[styles.body, bodyStyle]}>
                  Du kannst alles so lassen und direkt weitergehen.
                </Text>
                <View style={[styles.panel, panel]}>
                  <StepSlider
                    testID="max-distance-slider"
                    label="Maximale Gehstrecke"
                    value={maxKm}
                    values={DISTANCE_STEPS_KM}
                    format={formatDistanceStep}
                    onChange={setMaxKm}
                  />
                  <StepSlider
                    testID="min-stamps-slider"
                    label="Passende Stempel"
                    value={minStamps}
                    values={STAMP_STEPS}
                    format={formatStampStep}
                    onChange={setMinStamps}
                  />
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.label, { color: planner.text }]}>
                        Fahrten zwischen Parkplätzen erlauben
                      </Text>
                      <Text style={[styles.note, bodyStyle]}>
                        Die Fahrten zählen zu deiner Zeit.
                      </Text>
                    </View>
                    <ThemeSwitch
                      accessibilityLabel="Fahrten zwischen Parkplätzen erlauben"
                      accessibilityHint="Die Fahrten zählen zu deiner Zeit."
                      value={allowDrive}
                      onValueChange={setAllowDrive}
                      trackColor={{ true: '#2e6b4b', false: planner.border }}
                    />
                  </View>
                </View>
              </View>
            ) : null}
            {step === 2 && fromOnboarding ? (
              <View style={styles.content}>
                <Text style={[styles.heading, { color: planner.text }]}>
                  Wie willst du heute wandern?
                </Text>
                <Text style={[styles.body, bodyStyle]}>
                  Dein Wandertyp legt Wanderzeit und Anzahl der Stempelstellen fest.
                </Text>
                <HikingStyleChoices
                  selected={style}
                  inline
                  allowNone={false}
                  disabled={busy}
                  onSelect={(next) => { if (next !== 'none') chooseStyle(next); }}
                />
                {planStatus}
              </View>
            ) : null}
            {step === groupStep && !fromOnboarding ? (
              <View style={styles.content}>
                <Text style={[styles.heading, { color: planner.text }]}>
                  Für wen planst du?
                </Text>
                <Text style={[styles.body, bodyStyle]}>
                  Allein unterwegs oder gemeinsam neue Stempel sammeln.
                </Text>
                {group.isLoading && audience === null ? (
                  <ActivityIndicator color={planner.accent} />
                ) : null}
                {(['solo', 'group'] as const).map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    aria-checked={audience === value}
                    accessibilityState={{ checked: audience === value }}
                    disabled={busy}
                    onPress={() => setAudience(value)}
                    style={[
                      styles.choice,
                      {
                        backgroundColor:
                          audience === value ? planner.soft : planner.surface,
                        borderColor:
                          audience === value ? planner.accent : planner.border,
                      },
                    ]}>
                    <Feather
                      name={value === 'solo' ? 'user' : 'users'}
                      size={26}
                      color={planner.accent}
                    />
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={[styles.label, { color: planner.text }]}>
                        {value === 'solo' ? 'Nur ich' : 'Mit Gruppe'}
                      </Text>
                      <Text style={[styles.note, bodyStyle]}>
                        {value === 'solo'
                          ? 'Neue Stempel für mich entdecken.'
                          : 'Gemeinsam mit Freunden oder weiteren Heften sammeln.'}
                      </Text>
                    </View>
                    <IconSwap
                      name={audience === value ? 'check-circle' : 'circle'}
                      size={22}
                      color={planner.accent}
                    />
                  </Pressable>
                ))}
                {audience === 'solo' ? (
                  <View
                    style={[styles.panel, { backgroundColor: planner.soft }]}>
                    <Text style={[styles.label, { color: planner.text }]}>
                      Deine fehlenden Stempel
                    </Text>
                    <Text style={[styles.body, bodyStyle]}>
                      Wir berücksichtigen nur Stempel, die du noch nicht gesammelt hast.
                    </Text>
                  </View>
                ) : null}
                {audience === 'group' ? (
                  <>
                    <View style={[styles.panel, panel]}>
                      <View style={styles.row}>
                        <Text
                          style={[
                            styles.label,
                            { color: planner.text, flex: 1 },
                          ]}>
                          Deine Wandergruppe
                        </Text>
                        <GroupSelector />
                      </View>
                      <View style={[styles.row, { flexWrap: 'wrap' }]}>
                        <Text style={[styles.body, { color: planner.text }]}>
                          Du
                        </Text>
                        {group.selectedMembers.map((member, n) => (
                          <View key={member.id} style={styles.member}>
                            <FriendAvatar
                              name={member.name}
                              image={member.picture}
                              index={n}
                              size={32}
                              radius={16}
                            />
                            <Text style={[styles.note, { color: planner.text }]}>
                              {member.name}
                            </Text>
                          </View>
                        ))}
                      </View>
                      {!group.selectedFriendIds.length ? (
                        <Text style={[styles.note, bodyStyle]}>
                          Wähle mindestens einen Freund oder ein weiteres Heft
                          aus oder plane mit „Nur ich“.
                        </Text>
                      ) : null}
                    </View>
                    {(['missing_all', 'missing_any'] as const).map((mode) => (
                      <Pressable
                        key={mode}
                        accessibilityRole="radio"
                        aria-checked={groupMode === mode}
                        accessibilityState={{ checked: groupMode === mode }}
                        onPress={() => setGroupMode(mode)}
                        disabled={busy}
                        style={[
                          styles.choice,
                          {
                            backgroundColor:
                              groupMode === mode ? planner.soft : planner.surface,
                            borderColor:
                              groupMode === mode
                                ? planner.accent
                                : planner.border,
                          },
                        ]}>
                        <IconSwap
                          name={groupMode === mode ? 'check-circle' : 'circle'}
                          size={22}
                          color={planner.accent}
                        />
                        <View style={{ flex: 1, gap: 5 }}>
                          <Text style={[styles.label, { color: planner.text }]}>
                            {mode === 'missing_all'
                              ? 'Fehlt allen'
                              : 'Fehlt mindestens einer Person'}
                          </Text>
                          <Text style={[styles.note, bodyStyle]}>
                            {mode === 'missing_all'
                              ? 'Für alle in der Gruppe neu.'
                              : 'Jemandem fehlt dieser Stempel noch.'}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </>
                ) : null}
                {planStatus}
              </View>
            ) : null}
          </Animated.ScrollView>
          {/* On small phones, the button and the keyboard would leave no room for the suggestions. */}
          {step === 1 && keyboardOpen ? null : <View style={[styles.footer, { backgroundColor: planner.background }]}>
            <WideFill color={planner.background} />
            {confirmedOffline ? (
              <Text style={[styles.note, bodyStyle]}>
                Zum Berechnen und Speichern brauchst du eine Internetverbindung.
              </Text>
            ) : null}
            {step === 1 ? (
              <PlannerButton
                title="Weiter"
                disabled={!start}
                onPress={() => setStep(2)}
              />
            ) : null}
            {step === 2 && !fromOnboarding ? (
              <PlannerButton
                title="Weiter"
                disabled={!validBudget}
                onPress={() => setStep(3)}
              />
            ) : null}
            {step === 3 && !fromOnboarding ? (
              <PlannerButton title="Weiter" onPress={() => setStep(groupStep)} />
            ) : null}
            {step === resultStep - 1 ? (
              <PlannerButton
                sparkle
                accessibilityHint={confirmedOffline ? 'Nur mit Internetverbindung' : undefined}
                loading={busy}
                title={
                  busy
                    ? 'Touren werden gesucht …'
                    : generation.error
                      ? 'Erneut Touren finden'
                      : 'Touren finden'
                }
                disabled={
                  calculationDisabled ||
                  busy ||
                  !start ||
                  !validBudget ||
                  (fromOnboarding && !style) ||
                  audience === null ||
                  (audience === 'group' && !group.selectedFriendIds.length)
                }
                onPress={() => void generate()}
              />
            ) : null}
          </View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  safe: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  premium: { fontSize: 10, letterSpacing: 1.2, fontWeight: '600' },
  scroll: { paddingBottom: 24, gap: 16 },
  content: { paddingHorizontal: 24, gap: 17 },
  heading: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  body: { fontSize: 17, lineHeight: 25 },
  label: { fontSize: 17, fontWeight: '600' },
  note: { fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  panel: {
    padding: 16,
    borderRadius: 18,
    gap: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    minHeight: 48,
    padding: 12,
    fontSize: 17,
    borderWidth: 1,
    borderRadius: 12,
  },
  clockWrap: { alignItems: 'center', paddingTop: 12, paddingBottom: 4 },
  clock: {
    width: 214,
    height: 214,
    borderRadius: 107,
    borderWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  clockValue: {
    fontSize: 36,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  clockCaption: { fontSize: 13 },
  hiker: {
    position: 'absolute',
    top: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  timeChip: {
    flex: 1,
    minWidth: 60,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    gap: 15,
    borderWidth: 1.5,
    borderRadius: 18,
    minHeight: 90,
  },
  footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, gap: 8 },
  error: { color: colors.ink('#ac3427'), fontSize: 15, lineHeight: 23 },
  mapToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  parkingRow: {
    minHeight: 48,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  member: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  saved: { paddingHorizontal: 24, fontSize: 15, lineHeight: 23 },
}));
