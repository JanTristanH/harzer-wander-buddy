import { INVALID_CREDENTIALS } from '@/lib/login-error';
import { useMotionPreference } from '@/hooks/motion-preference';
import { MotionButton } from '@/components/ui/motion';
import { Image } from 'expo-image';
import { Link, Redirect } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LegalLinks } from '@/components/legal-links';
import { BackButton, BuddyBackground, PageButton, useBuddyBack } from '@/components/page-shell';
import { ProviderLogo, providerName } from '@/components/provider-logo';
import { BuddyColors, Design, Fonts } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { readOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { isStaticWebsite, openLiveAppLogin } from '@/lib/static-website';

const logo = require('@/assets/images/icon.png');

export default function LoginScreen() {
  return isStaticWebsite ? <StaticLoginRedirect /> : <LiveLoginScreen />;
}

function StaticLoginRedirect() {
  useEffect(() => { openLiveAppLogin(); }, []);
  return <View><Text>Weiter zur Anmeldung …</Text></View>;
}

function LiveLoginScreen() {
  const { authError, configError, currentUserProfile, hasCompletedOnboarding, isAuthenticated, isLoading, login, signup, resetPassword, updatePassword, passwordRecovery, authNotice, loginWithProvider } =
    useAuth();

  const goBack = useBuddyBack('/(tabs)');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const reduced = useMotionPreference();
  const shake = React.useRef(new Animated.Value(0)).current;
  const [edited, setEdited] = useState(false);
  const invalid = !edited && !configError && !passwordRecovery && authError === INVALID_CREDENTIALS;
  useEffect(() => {
    shake.setValue(0);
    if (!invalid || reduced) return;
    const animation = Animated.sequence([-10, 10, -6, 6, -3, 0].map(toValue =>
      Animated.timing(shake, { toValue, duration: 60, useNativeDriver: Platform.OS !== 'web' })));
    animation.start();
    return () => animation.stop();
  }, [invalid, reduced, shake]);
  const isBasic = appConfig.authMode === 'basic';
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
      return <ActivityIndicator accessibilityLabel="Anmeldung wird abgeschlossen" color="#315B43" />;
    }
    return <Redirect href={hasCompletedOnboarding && !resumePlan ? '/(tabs)' : '/onboarding'} />;
  }

  const errorMessage = configError || (edited && authError === INVALID_CREDENTIALS ? null : authError);

  const providers = !isBasic && !passwordRecovery
    ? (appConfig.supabaseOAuthProviders || '').split(',').map(provider => provider.trim()).filter(Boolean)
    : [];
  const blocked = !!configError || isLoading;

  return (
    <BuddyBackground>
      <ScrollView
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

          {providers.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.heading}>Mit Social Account anmelden</Text>
              {providers.map(provider => (
                <MotionButton
                  key={provider}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: blocked }}
                  disabled={blocked}
                  onPress={() => void loginWithProvider?.(provider)}
                  style={[styles.providerButton, blocked && styles.disabled]}>
                  <View style={styles.providerLogo}><ProviderLogo provider={provider} /></View>
                  <Text style={styles.providerLabel}>{`Mit ${providerName(provider)} anmelden`}</Text>
                </MotionButton>
              ))}
              <Text style={styles.divider}>ODER</Text>
            </View>
          ) : null}

          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.heading}>
              {passwordRecovery ? 'Neues Passwort festlegen' : isBasic ? 'Mit Nutzernamen anmelden' : 'Mit deiner E-Mail-Adresse anmelden'}
            </Text>
            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
            {authNotice ? <Text style={styles.copy}>{authNotice}</Text> : null}

            <View style={styles.fields}>
              {!passwordRecovery ? (
                <TextInput accessibilityLabel={isBasic ? 'Nutzername' : 'E-Mail'} placeholder={isBasic ? 'Nutzername' : 'E-Mail-Adresse'}
                  placeholderTextColor={BuddyColors.placeholder} autoCapitalize="none" keyboardType={isBasic ? 'default' : 'email-address'}
                  autoComplete="username" value={username} onChangeText={value => { setEdited(true); setUsername(value); }} style={styles.input} />
              ) : null}
              <Animated.View style={{ transform: [{ translateX: shake }] }}>
                <TextInput accessibilityLabel="Passwort" placeholder="Passwort" placeholderTextColor={BuddyColors.placeholder} secureTextEntry
                  autoComplete={passwordRecovery ? 'new-password' : 'current-password'} value={password}
                  onChangeText={value => { setEdited(true); setPassword(value); }}
                  style={[styles.input, invalid && { borderColor: '#b42318' }]} />
              </Animated.View>
            </View>

            {!isBasic && !passwordRecovery ? (
              <MotionButton accessibilityRole="link" onPress={() => void resetPassword?.(username)} style={styles.forgotLink}>
                <Text style={styles.forgotLabel}>Passwort vergessen?</Text>
              </MotionButton>
            ) : null}

            <PageButton
              disabled={blocked}
              label={isLoading ? 'Wird vorbereitet...' : passwordRecovery ? 'Neues Passwort speichern' : 'Anmelden'}
              onPress={() => {
                setEdited(false);
                void (passwordRecovery ? updatePassword?.(password) : login(username, password));
              }}
              variant="primary"
            />
          </View>

          {!isBasic && !passwordRecovery ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.heading}>Du hast noch kein Konto?</Text>
              <Text style={styles.copy}>Bestehende Konten: Deine bisherigen App-Daten bleiben erhalten. Nach der erneuten Registrierung muss der Support die Kontozuordnung anhand eines Besitznachweises bestätigen. Gleiche E-Mail-Adressen werden nicht automatisch verknüpft.</Text>
              <PageButton disabled={blocked} label="Konto erstellen" onPress={() => void signup(username, password)} variant="secondary" />
            </View>
          ) : null}

          <Text style={styles.copy}>Dein Profilname und Profilbild sind für andere angemeldete Nutzer auffindbar. Informationen über Standort, Kontodaten und Löschung findest du unter Datenschutz.</Text>
          {!hasCompletedOnboarding ? (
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
          <LegalLinks />
        </View>
      </ScrollView>
    </BuddyBackground>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 32 },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 64, height: 64, borderRadius: 16 },
  brandName: { flexShrink: 1, color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 28 },
  section: { gap: 14 },
  heading: { color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 30 },
  providerButton: {
    minHeight: 56, borderRadius: 18, borderWidth: 2, borderColor: BuddyColors.accent, backgroundColor: '#FFFFFF',
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18,
  },
  providerLogo: { width: 28, alignItems: 'center', justifyContent: 'center' },
  providerLabel: { flex: 1, color: BuddyColors.accent, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center', marginRight: 28 },
  divider: { color: BuddyColors.eyebrow, fontSize: 12, fontWeight: '700', letterSpacing: 2, marginTop: 4 },
  panel: { backgroundColor: BuddyColors.selected, borderRadius: 24, padding: 20, gap: 16 },
  fields: { gap: 12 },
  input: {
    minHeight: 56, borderWidth: 1, borderColor: BuddyColors.inputBorder, borderRadius: 16, backgroundColor: '#FFFFFF',
    paddingHorizontal: 16, paddingVertical: 14, color: BuddyColors.titleText, fontSize: 17,
  },
  forgotLink: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  forgotLabel: { color: BuddyColors.titleText, fontSize: 15, textDecorationLine: 'underline' },
  copy: { color: BuddyColors.body, fontSize: 14, lineHeight: 21 },
  errorText: { color: BuddyColors.error, fontSize: 13, lineHeight: 19 },
  disabled: { opacity: 0.48 },
  noteCard: {
    borderRadius: 24,
    backgroundColor: 'rgba(233, 226, 214, 0.86)',
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 8,
  },
  noteTitle: { color: '#263127', fontSize: 14, lineHeight: 18, fontWeight: '700' },
  noteCopy: { color: '#5a6655', fontSize: 12, lineHeight: 18 },
  noteLink: {
    minHeight: Design.touch,
    paddingVertical: 14,
    color: '#2f6d49',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
});
