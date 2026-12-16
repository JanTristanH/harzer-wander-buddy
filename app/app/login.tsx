import { INVALID_CREDENTIALS } from '@/lib/login-error';
import { useMotionPreference } from '@/hooks/motion-preference';
import { MotionButton } from '@/components/ui/motion';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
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
  type PressableProps,
  type ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LegalLinks } from '@/components/legal-links';
import { Design, Fonts } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { readOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { isStaticWebsite, openLiveAppLogin } from '@/lib/static-website';

const bearIllustration = require('@/assets/images/buddy/portrait.png');

type ActionButtonProps = Omit<PressableProps, 'style'> & Pick<ViewProps, 'style'> & {
  label: string;
  variant?: 'primary' | 'secondary';
};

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

  return (
    <LinearGradient colors={['#f7f5ef', '#f1eee5', '#ece7dc']} style={styles.gradient}>
      <StatusBar style="dark" />
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <Link href="/(tabs)" accessibilityLabel="Zurück zu den Stempelstellen" style={styles.backLink}>← Stempelstellen</Link>
          <Text style={styles.eyebrow}>Dein Stempelpass</Text>

          <View style={styles.heroCard}>
            <View style={styles.heroTextColumn}>
              <Text style={styles.title}>Willkommen zurück</Text>
              <Text style={styles.copy}>
                Sammle deine Stempel, plane Touren und entdecke den Harz mit Freunden.
              </Text>
            </View>
            <Image accessibilityLabel="" accessible={false} contentFit="contain" source={bearIllustration} style={styles.heroImage} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Konto</Text>
            {!isBasic ? <Text style={styles.cardCopy}>Bestehende Konten: Deine bisherigen App-Daten bleiben erhalten. Nach der erneuten Registrierung muss der Support die Kontozuordnung anhand eines Besitznachweises bestätigen. Gleiche E-Mail-Adressen werden nicht automatisch verknüpft.</Text> : null}
            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
            {authNotice ? <Text style={styles.copy}>{authNotice}</Text> : null}

            {(
              <View style={styles.buttonColumn}>
                <TextInput accessibilityLabel={isBasic ? "Nutzername" : "E-Mail"} placeholder={isBasic ? "Nutzername" : "E-Mail"} autoCapitalize="none"
                  autoComplete="username" value={username} onChangeText={value => { setEdited(true); setUsername(value); }} style={styles.input} />
                <Animated.View style={{ transform: [{ translateX: shake }] }}>
                  <TextInput accessibilityLabel="Passwort" placeholder="Passwort" secureTextEntry
                  autoComplete="current-password" value={password} onChangeText={value => { setEdited(true); setPassword(value); }}
                    style={[styles.input, invalid && { borderColor: '#b42318' }]} />
                </Animated.View>
              </View>
            )}
            <View style={styles.buttonColumn}>
              <ActionButton
                disabled={!!configError || isLoading}
                label={isLoading ? 'Wird vorbereitet...' : passwordRecovery ? 'Neues Passwort speichern' : 'Anmelden'}
                onPress={() => {
                  setEdited(false);
                  void (passwordRecovery ? updatePassword?.(password) : login(username, password));
                }}
                variant="primary"
              />
              {!isBasic ? <ActionButton
                disabled={!!configError || isLoading}
                label={isLoading ? 'Wird vorbereitet...' : 'Konto erstellen'}
                onPress={() => void signup(username, password)}
              /> : null}
              {!isBasic && !passwordRecovery ? <ActionButton label="Passwort vergessen" onPress={() => void resetPassword?.(username)} /> : null}
              {!isBasic ? (appConfig.supabaseOAuthProviders || '').split(',').filter(Boolean).map(provider =>
                <ActionButton key={provider} label={`Mit ${provider} anmelden`} onPress={() => void loginWithProvider?.(provider)} />) : null}
            </View>
          </View>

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
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1, borderColor: '#bda981', borderRadius: 12, padding: 14, color: '#263127',
  },
  gradient: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  backLink: {
    color: Design.color.brand,
    minHeight: Design.touch,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: '600',
  },
  scrollContent: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 32,
    minHeight: '100%',
    justifyContent: 'center',
  },
  eyebrow: {
    color: '#61705f',
    fontSize: 12,
    letterSpacing: 2.2,
    lineHeight: 16,
    textTransform: 'uppercase',
    marginBottom: 18,
  },
  heroCard: {
    backgroundColor: 'transparent',
    borderRadius: Design.radius.card,
    paddingHorizontal: 0,
    paddingVertical: 8,
    marginBottom: 18,
    flexDirection: 'column-reverse',
    alignItems: 'flex-start',
    gap: 16,
  },
  heroTextColumn: {
    width: '100%',
    gap: 10,
  },
  title: {
    color: '#11100d',
    fontSize: 28,
    lineHeight: 36,
    fontFamily: Fonts.sans,
    fontWeight: '700',
  },
  copy: {
    color: '#5a6655',
    fontSize: 14,
    lineHeight: 21,
  },
  heroImage: {
    width: 72,
    height: 72,
  },
  card: {
    backgroundColor: Design.color.surface,
    borderRadius: Design.radius.card,
    padding: 20,
    gap: 14,
    shadowColor: '#bda981',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 5,
  },
  cardTitle: {
    color: '#263127',
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  cardCopy: {
    color: Design.color.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  errorText: {
    color: '#8a2d1f',
    fontSize: 12,
    lineHeight: 18,
  },
  buttonColumn: {
    gap: 12,
  },
  actionButton: {
    minHeight: 54,
    borderRadius: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonPrimary: {
    backgroundColor: '#397b52',
  },
  actionButtonSecondary: {
    backgroundColor: '#e8dfcf',
  },
  actionButtonDisabled: {
    opacity: 0.48,
  },
  actionButtonLabel: {
    fontSize: 14,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
  },
  actionButtonLabelPrimary: {
    color: Design.color.canvas,
  },
  actionButtonLabelSecondary: {
    color: '#374337',
  },
  noteCard: {
    marginTop: 18,
    borderRadius: 24,
    backgroundColor: 'rgba(233, 226, 214, 0.86)',
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 8,
  },
  noteTitle: {
    color: '#263127',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  noteCopy: {
    color: '#5a6655',
    fontSize: 12,
    lineHeight: 18,
  },
  noteLink: {
    minHeight: Design.touch,
    paddingVertical: 14,
    color: '#2f6d49',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
});
