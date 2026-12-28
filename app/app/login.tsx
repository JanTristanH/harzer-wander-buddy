import { KeyboardScrollView } from '@/components/keyboard-viewport';
import { INVALID_CREDENTIALS } from '@/lib/login-error';
import { useMotionPreference } from '@/hooks/motion-preference';
import { MotionButton } from '@/components/ui/motion';
import { Image } from 'expo-image';
import { Link, useFocusEffect, useLocalSearchParams, useNavigation, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppleSignInButton } from '@/components/apple-sign-in-button';
import { LegalLinks } from '@/components/legal-links';
import { BackButton, BuddyBackground, PageButton, PageCard, PageShell, useBuddyBack } from '@/components/page-shell';
import { ProviderLogo, providerName } from '@/components/provider-logo';
import { Design, Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { APPLE_PROVIDER, providersForPlatform } from '@/lib/apple-auth';
import { useAuth } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { readOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { resetTo } from '@/lib/reset-navigation';
import { isStaticWebsite, openLiveAppLogin } from '@/lib/static-website';
import { webKeyDown } from '@/lib/web-key-down';

const logo = require('@/assets/images/icon.png');

const accountTabs = [
  { id: 'login', label: 'Anmelden' },
  { id: 'signup', label: 'Registrieren' },
] as const;
type AccountTab = (typeof accountTabs)[number]['id'];
type FormMode = AccountTab | 'recovery';

export default function LoginScreen() {
  return isStaticWebsite ? <StaticLoginRedirect /> : <LiveLoginScreen />;
}

function StaticLoginRedirect() {
  const colors = useTheme();
  useEffect(() => { openLiveAppLogin(); }, []);
  return (
    <BuddyBackground>
      <Text style={{ color: colors.ink('#000000') }}>Weiter zur Anmeldung …</Text>
    </BuddyBackground>
  );
}

function SignedInRedirect({ href }: { href: Href }) {
  const router = useRouter();
  const navigation = useNavigation();
  useFocusEffect(useCallback(() => {
    // Signing in ends the guest onboarding: going back must not lead into it again.
    if (navigation.getState()?.routes.some((route) => route.name === 'onboarding')) resetTo(router, href);
    else router.replace(href);
  }, [href, navigation, router]));
  return null;
}

function ConfirmationScreen({ email, resendAt, onBack }: { email: string; resendAt: number; onBack: () => void }) {
  const styles = useStyles();
  const { resendConfirmation, isLoading, authError, authNotice } = useAuth();
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const waiting = seconds > 0;
  const signInMethods = ['E-Mail und Passwort', ...providersForPlatform(appConfig.supabaseOAuthProviders).map(providerName)].join(', ');
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting, resendAt]);

  return (
    <PageShell title="Prüfe dein Postfach" eyebrow="Registrierung" onBack={onBack} maxWidth={480}>
      <PageCard style={styles.section}>
        <Text style={styles.copy}>Wir haben deine Anfrage für <Text style={styles.fieldLabel}>{email}</Text> erhalten. Ist eine Bestätigung nötig, solltest du in Kürze eine E-Mail mit einem Link bekommen.</Text>
        <Text style={styles.copy}>
          {Platform.OS === 'web'
            ? 'Öffne den Link auf diesem Gerät im selben Browser, um dein Konto zu aktivieren.'
            : 'Öffne den Link auf diesem Handy. Danach geht es automatisch in der App weiter.'}
        </Text>
        <Text style={styles.copy}>Keine E-Mail erhalten? Schau auch im Spam-Ordner nach. Falls du schon ein Konto hast, geh zur Anmeldung und nutze die Methode, mit der du es erstellt hast ({signInMethods}).</Text>
        {authError ? <Text accessibilityRole="alert" style={styles.errorText}>{authError}</Text> : null}
        {authNotice ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{authNotice}</Text> : null}
        <PageButton variant="primary" disabled={waiting || isLoading}
          label={waiting ? `Erneut anfordern in ${seconds} s` : isLoading ? 'Wird angefordert …' : 'E-Mail erneut anfordern'}
          onPress={() => void resendConfirmation?.()} />
        <PageButton variant="secondary" label="Zur Anmeldung" disabled={isLoading} onPress={onBack} />
      </PageCard>
    </PageShell>
  );
}

function LiveLoginScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const { pendingConfirmation, clearAuthFeedback, authError, configError, currentUserProfile, hasCompletedOnboarding, isAuthenticated, isLoading, login, signup, resetPassword, updatePassword, passwordRecovery, authNotice, loginWithProvider } =
    useAuth();

  const goBack = useBuddyBack('/(tabs)');
  const [username, setUsername] = useState('');
  const [passwords, setPasswords] = useState({ login: '', signup: '', recovery: '' });
  // Guests who want to save a planned round open the registration first.
  const { mode: requestedMode, save: savingRound } = useLocalSearchParams<{ mode?: string; save?: string }>();
  const [tab, setTab] = useState<AccountTab>(requestedMode === 'signup' ? 'signup' : 'login');
  const [confirmation, setConfirmation] = useState('');
  const [checkPasswords, setCheckPasswords] = useState(false);
  const [feedbackMode, setFeedbackMode] = useState<FormMode>('login');
  const isBasic = appConfig.authMode === 'basic';
  const showTabs = !isBasic && !passwordRecovery;
  const mode = passwordRecovery ? 'recovery' : showTabs ? tab : 'login';
  const isSignup = mode === 'signup';
  const submitted = useRef(false);
  function beginAction() {
    submitted.current = true;
    setFeedbackMode(mode);
  }
  // Leave incoming callback errors intact until this form has handled an action.
  useEffect(() => () => {
    if (submitted.current) clearAuthFeedback?.();
  }, [clearAuthFeedback]);
  const tabRefs = useRef<Partial<Record<AccountTab, ComponentRef<typeof Pressable> | null>>>({});
  const reduced = useMotionPreference();
  const shake = React.useRef(new Animated.Value(0)).current;
  const [edited, setEdited] = useState(false);
  const showFeedback = mode === feedbackMode || passwordRecovery;
  const invalid = mode === 'login' && showFeedback && !edited && !configError && authError === INVALID_CREDENTIALS;
  useEffect(() => {
    shake.setValue(0);
    if (!invalid || reduced) return;
    const animation = Animated.sequence([-10, 10, -6, 6, -3, 0].map(toValue =>
      Animated.timing(shake, { toValue, duration: 60, useNativeDriver: Platform.OS !== 'web' })));
    animation.start();
    return () => animation.stop();
  }, [invalid, reduced, shake]);
  const [resumePlan, setResumePlan] = useState<boolean | null>(null);
  const signedIn = isAuthenticated && !isLoading && !passwordRecovery;

  useEffect(() => {
    if (!signedIn || !hasCompletedOnboarding) return;
    let active = true;
    void readOnboardingPlanDraft(currentUserProfile?.id)
      .then((draft) => { if (active) setResumePlan(!!draft); })
      .catch(() => { if (active) setResumePlan(false); });
    return () => { active = false; };
  }, [currentUserProfile?.id, hasCompletedOnboarding, signedIn]);

  if (signedIn) {
    if (hasCompletedOnboarding && resumePlan === null) {
      return <ActivityIndicator accessibilityLabel="Anmeldung wird abgeschlossen" color={colors.ink('#315b43')} />;
    }
    return <SignedInRedirect href={hasCompletedOnboarding && !resumePlan ? '/(tabs)' : '/onboarding'} />;
  }

  if (pendingConfirmation && !passwordRecovery) {
    return <ConfirmationScreen {...pendingConfirmation} onBack={() => {
      clearAuthFeedback?.();
      setTab('login');
      setPasswords(previous => ({ ...previous, signup: '' }));
      setConfirmation('');
    }} />;
  }

  const hideCredentialError = mode === 'login' && edited && authError === INVALID_CREDENTIALS;
  const errorMessage = configError || (showFeedback && !hideCredentialError ? authError : null);

  const providers = showTabs ? providersForPlatform(appConfig.supabaseOAuthProviders) : [];
  const blocked = !!configError || isLoading;
  const usernameLabel = isBasic ? 'Nutzername' : 'E-Mail';
  const actionLabel = passwordRecovery ? 'Neues Passwort speichern' : isSignup ? 'Konto erstellen' : 'Anmelden';

  function handleTabKey(event: KeyboardEvent, current: AccountTab) {
    if (isLoading || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: AccountTab;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        next = current === 'login' ? 'signup' : 'login';
        break;
      case 'Home':
        next = 'login';
        break;
      case 'End':
        next = 'signup';
        break;
      default:
        return;
    }
    event.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <BuddyBackground>
      <KeyboardScrollView
        bounces={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.column}>
          <BackButton label="Zurück zu den Stempelstellen" onPress={goBack} />

          <View accessibilityRole="header" style={styles.brand}>
            <Image accessibilityLabel="" accessible={false} contentFit="cover" source={logo} style={styles.logo} />
            <Text style={styles.brandName}>Harzer{'\n'}Wander Buddy</Text>
          </View>

          {showTabs ? (
            <View accessibilityRole="tablist" accessibilityLabel="Konto" style={styles.tabList}>
              {accountTabs.map(({ id, label }) => {
                const selected = id === tab;
                return (
                  <Pressable
                    key={id}
                    ref={element => { tabRefs.current[id] = element; }}
                    nativeID={`account-tab-${id}`}
                    accessibilityRole="tab"
                    accessibilityLabel={label}
                    accessibilityState={{ selected, disabled: isLoading }}
                    aria-controls={`account-panel-${id}`}
                    aria-selected={selected}
                    {...(Platform.OS === 'web' ? { onKeyDown: webKeyDown((event) => handleTabKey(event, id)) } : {})}
                    tabIndex={Platform.OS === 'web' ? (selected && !isLoading ? 0 : -1) : undefined}
                    disabled={isLoading}
                    onPress={() => setTab(id)}
                    style={({ pressed }) => [styles.tab, selected && styles.selectedTab, pressed && styles.pressedTab]}>
                    <Text style={[styles.tabLabel, selected && styles.selectedTabLabel]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View
            key={mode}
            role={showTabs ? 'tabpanel' : undefined}
            nativeID={showTabs ? `account-panel-${tab}` : undefined}
            aria-labelledby={showTabs ? `account-tab-${tab}` : undefined}
            style={styles.formSection}>
            <View style={styles.panel}>
              <Text accessibilityRole="header" style={styles.heading}>
                {passwordRecovery ? 'Neues Passwort festlegen' : isSignup ? 'Dein neues Konto' : isBasic ? 'Mit Nutzernamen anmelden' : 'Mit deiner E-Mail-Adresse anmelden'}
              </Text>
              {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
              {showFeedback && authNotice ? (
                <Text aria-live="polite" accessibilityLiveRegion="polite" style={styles.copy}>{authNotice}</Text>
              ) : null}

              <View style={styles.fields}>
                {!passwordRecovery ? (
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>{usernameLabel}</Text>
                    <TextInput accessibilityLabel={usernameLabel} autoCapitalize="none" keyboardType={isBasic ? 'default' : 'email-address'}
                      autoComplete={isSignup ? 'email' : 'username'} value={username}
                      onChangeText={value => { setEdited(true); setUsername(value); }} style={styles.input} />
                  </View>
                ) : null}
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Passwort</Text>
                  <Animated.View style={{ transform: [{ translateX: shake }] }}>
                    <TextInput accessibilityLabel="Passwort" secureTextEntry
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={passwords[mode]}
                      onChangeText={value => {
                        if (mode === 'login') setEdited(true);
                        setPasswords(previous => ({ ...previous, [mode]: value }));
                      }}
                      style={[styles.input, invalid && { borderColor: colors.line('#b42318') }]} />
                  </Animated.View>
                </View>
                {isSignup ? (
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Passwort wiederholen</Text>
                    <TextInput accessibilityLabel="Passwort wiederholen" secureTextEntry autoComplete="new-password"
                      value={confirmation} onChangeText={setConfirmation} style={styles.input} />
                    {checkPasswords && (!confirmation || confirmation !== passwords.signup) ? (
                      <Text accessibilityRole="alert" style={styles.errorText}>
                        {confirmation ? 'Die Passwörter stimmen nicht überein.' : 'Bitte wiederhole dein Passwort.'}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>

              {showTabs && !isSignup ? (
                <MotionButton
                  accessibilityRole="link"
                  accessibilityState={{ disabled: blocked }}
                  disabled={blocked}
                  onPress={() => {
                    beginAction();
                    void resetPassword?.(username);
                  }}
                  style={[styles.forgotLink, blocked && styles.disabled]}>
                  <Text style={styles.forgotLabel}>Passwort vergessen?</Text>
                </MotionButton>
              ) : null}

              <PageButton
                disabled={blocked}
                label={isLoading ? 'Wird vorbereitet...' : actionLabel}
                onPress={() => {
                  if (isSignup && (!confirmation || confirmation !== passwords.signup)) {
                    setCheckPasswords(true);
                    return;
                  }
                  setCheckPasswords(false);
                  setEdited(false);
                  beginAction();
                  if (passwordRecovery) void updatePassword?.(passwords.recovery);
                  else if (isSignup) void signup(username.trim(), passwords.signup);
                  else void login(username, passwords.login);
                }}
                variant="primary"
              />
            </View>

            {providers.length ? (
              <View style={styles.section}>
                <Text style={styles.divider}>ODER</Text>
                <Text accessibilityRole="header" style={styles.heading}>{isSignup ? 'Mit Social Account registrieren' : 'Mit Social Account anmelden'}</Text>
                {providers.map(provider => provider === APPLE_PROVIDER ? (
                  <AppleSignInButton
                    key={provider}
                    disabled={blocked}
                    onPress={() => {
                      beginAction();
                      void loginWithProvider?.(provider);
                    }}
                    type={isSignup ? 'SIGN_UP' : 'SIGN_IN'}
                  />
                ) : (
                  <MotionButton
                    key={provider}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: blocked }}
                    disabled={blocked}
                    onPress={() => {
                      beginAction();
                      void loginWithProvider?.(provider);
                    }}
                    style={[styles.providerButton, blocked && styles.disabled]}>
                    <View style={styles.providerLogo}><ProviderLogo provider={provider} /></View>
                    <Text style={styles.providerLabel}>{`Mit ${providerName(provider)} ${isSignup ? 'registrieren' : 'anmelden'}`}</Text>
                  </MotionButton>
                ))}
              </View>
            ) : null}

            {isSignup ? (
              <Text style={styles.copy}>Bestehende Konten: Deine bisherigen App-Daten bleiben erhalten. Nach der erneuten Registrierung muss der Support die Kontozuordnung anhand eines Besitznachweises bestätigen. Gleiche E-Mail-Adressen werden nicht automatisch verknüpft.</Text>
            ) : null}
          </View>
          {showTabs && Platform.OS === 'web' ? (
            <View
              key={isSignup ? 'login' : 'signup'}
              nativeID={`account-panel-${isSignup ? 'login' : 'signup'}`}
              style={styles.hiddenPanel}
            />
          ) : null}

          <Text style={styles.copy}>Dein Profilname und Profilbild sind für andere angemeldete Nutzer auffindbar. Informationen über Standort, Kontodaten und Löschung findest du unter Datenschutz.</Text>
          {savingRound === '1' ? (
            <View style={styles.noteCard}>
              <Text style={styles.noteTitle}>Deine Runde wartet</Text>
              <Text style={styles.noteCopy}>
                Nach der Anmeldung wird deine geplante Runde in „Meine Touren“ gespeichert.
              </Text>
            </View>
          ) : !hasCompletedOnboarding ? (
            <View style={styles.noteCard}>
              <Text style={styles.noteTitle}>Neu hier?</Text>
              <Text style={styles.noteCopy}>
                Probiere aus, wie Buddy deine erste Stempelrunde vorbereitet.
              </Text>
              <Link href="/onboarding" style={styles.noteLink}>
                Zum Onboarding
              </Link>
            </View>
          ) : null}
          <LegalLinks showAccount={false} />
        </View>
      </KeyboardScrollView>
    </BuddyBackground>
  );
}

const useStyles = themedStyles((colors) => ({
  scrollContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 32 },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 64, height: 64, borderRadius: 16 },
  brandName: { flexShrink: 1, color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 28 },
  tabList: {
    flexDirection: 'row', gap: 4, padding: 4, backgroundColor: colors.buddy.secondary, borderRadius: 18,
  },
  tab: {
    flex: 1, minHeight: Design.touch, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 8, paddingVertical: 8, borderRadius: 14, borderWidth: 2, borderColor: 'transparent',
  },
  selectedTab: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  pressedTab: { opacity: 0.88 },
  tabLabel: { color: colors.buddy.onSecondary, fontSize: 15, textAlign: 'center' },
  selectedTabLabel: { color: colors.buddy.titleText, fontWeight: '700' },
  formSection: { gap: 20 },
  hiddenPanel: { display: 'none' },
  section: { gap: 14 },
  heading: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 30 },
  providerButton: {
    minHeight: 56, borderRadius: 18, borderWidth: 2, borderColor: colors.buddy.accent, backgroundColor: colors.fill('#ffffff'),
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18,
  },
  providerLogo: { width: 28, alignItems: 'center', justifyContent: 'center' },
  providerLabel: { flex: 1, color: colors.buddy.accent, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center', marginRight: 28 },
  divider: { color: colors.buddy.eyebrow, fontSize: 12, fontWeight: '700', letterSpacing: 2, marginTop: 4 },
  panel: { backgroundColor: colors.buddy.selected, borderRadius: 24, padding: 20, gap: 16 },
  fields: { gap: 12 },
  field: { gap: 6 },
  fieldLabel: { color: colors.buddy.titleText, fontSize: 13, fontWeight: '600' },
  input: {
    minHeight: 56, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 16, backgroundColor: colors.fill('#ffffff'),
    paddingHorizontal: 16, paddingVertical: 14, color: colors.buddy.titleText, fontSize: 17,
  },
  forgotLink: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  forgotLabel: { color: colors.buddy.titleText, fontSize: 15, textDecorationLine: 'underline' },
  copy: { color: colors.buddy.body, fontSize: 14, lineHeight: 21 },
  errorText: { color: colors.buddy.error, fontSize: 13, lineHeight: 19 },
  disabled: { opacity: 0.48 },
  noteCard: {
    borderRadius: 24,
    backgroundColor: colors.fill('rgba(233, 226, 214, 0.86)'),
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 8,
  },
  noteTitle: { color: colors.ink('#263127'), fontSize: 14, lineHeight: 18, fontWeight: '700' },
  noteCopy: { color: colors.ink('#5a6655'), fontSize: 12, lineHeight: 18 },
  noteLink: {
    minHeight: Design.touch,
    paddingVertical: 14,
    color: colors.ink('#2f6d49'),
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
}));
