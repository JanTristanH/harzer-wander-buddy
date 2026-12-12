import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type PressableStateCallbackType,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LegalLinks } from '@/components/legal-links';
import { Design, Fonts } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { appConfig } from '@/lib/config';
import { readOnboardingPlanDraft } from '@/lib/onboarding-plan-draft';
import { isStaticWebsite, openLiveAppLogin } from '@/lib/static-website';

const bearIllustration = require('@/assets/images/onboarding-bear.png');

type ActionButtonProps = PressableProps & {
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
  const resolveStyle = (state: PressableStateCallbackType) =>
    typeof style === 'function' ? style(state) : style;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      style={(state) => [
        styles.actionButton,
        variant === 'primary' ? styles.actionButtonPrimary : styles.actionButtonSecondary,
        disabled && styles.actionButtonDisabled,
        state.pressed && !disabled && styles.actionButtonPressed,
        resolveStyle(state),
      ]}
      {...props}>
      <Text
        style={[
          styles.actionButtonLabel,
          variant === 'primary' ? styles.actionButtonLabelPrimary : styles.actionButtonLabelSecondary,
        ]}>
        {label}
      </Text>
    </Pressable>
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
  const { authError, configError, hasCompletedOnboarding, isAuthenticated, isLoading, login, signup, resetPassword, updatePassword, passwordRecovery, authNotice, loginWithProvider } =
    useAuth();
  const { legacyStep, beginLegacyLink, verifyLegacyAccount, cancelLegacyLink } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const isBasic = appConfig.authMode === 'basic';
  const [resumePlan, setResumePlan] = useState<boolean | null>(null);
  const signedIn = isAuthenticated && !isLoading && !passwordRecovery;

  useEffect(() => {
    if (!signedIn || !hasCompletedOnboarding) return;
    let active = true;
    void readOnboardingPlanDraft()
      .then((draft) => { if (active) setResumePlan(!!draft); })
      .catch(() => { if (active) setResumePlan(false); });
    return () => { active = false; };
  }, [hasCompletedOnboarding, signedIn]);

  if (signedIn) {
    if (hasCompletedOnboarding && resumePlan === null) {
      return <ActivityIndicator accessibilityLabel="Anmeldung wird abgeschlossen" color="#315B43" />;
    }
    return <Redirect href={hasCompletedOnboarding && !resumePlan ? '/(tabs)' : '/onboarding'} />;
  }

  const errorMessage = configError || authError;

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
            <Text style={styles.cardTitle}>{legacyStep ? 'Früheres Konto übernehmen' : 'Konto'}</Text>
            {legacyStep ? <Text style={styles.cardCopy}>{legacyStep === 'verify'
              ? 'Melde dich jetzt mit deinem früheren Konto an, um deine bisherigen Daten zu übernehmen.'
              : 'Melde dich zuerst mit deinem neuen Konto an oder erstelle eines.'}</Text> : null}
            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
            {authNotice ? <Text style={styles.copy}>{authNotice}</Text> : null}

            {legacyStep === 'verify' && !passwordRecovery ? (
              <View style={styles.buttonColumn}>
                <ActionButton
                  label="Beim früheren Konto anmelden"
                  disabled={isLoading}
                  variant="primary"
                  onPress={() => void verifyLegacyAccount?.()}
                />
              </View>
            ) : (
              <>
                <View style={styles.buttonColumn}>
                  <TextInput accessibilityLabel={isBasic ? "Nutzername" : "E-Mail"} placeholder={isBasic ? "Nutzername" : "E-Mail"} autoCapitalize="none"
                    autoComplete="username" value={username} onChangeText={setUsername} style={styles.input} />
                  <TextInput accessibilityLabel="Passwort" placeholder="Passwort" secureTextEntry
                    autoComplete="current-password" value={password} onChangeText={setPassword} style={styles.input} />
                </View>
                <View style={styles.buttonColumn}>
                  <ActionButton
                    disabled={!!configError || isLoading}
                    label={isLoading ? 'Wird vorbereitet...' : passwordRecovery ? 'Neues Passwort speichern' : 'Anmelden'}
                    onPress={() => void (passwordRecovery ? updatePassword?.(password) : login(username, password))}
                    variant="primary"
                  />
                  {!isBasic ? <ActionButton
                    disabled={!!configError || isLoading}
                    label={isLoading ? 'Wird vorbereitet...' : 'Konto erstellen'}
                    onPress={() => void signup(username, password)}
                  /> : null}
                  {!isBasic && !passwordRecovery ? <ActionButton label="Passwort vergessen" onPress={() => void resetPassword?.(username)} /> : null}
                  {!isBasic && !passwordRecovery ? (appConfig.supabaseOAuthProviders || '').split(',').filter(Boolean).map(provider =>
                    <ActionButton key={provider} disabled={!!configError || isLoading} label={`Mit ${provider === 'google' ? 'Google' : provider} anmelden`}
                      onPress={() => void loginWithProvider?.(provider)} />) : null}
                </View>
              </>
            )}
            {!passwordRecovery && (legacyStep ? (
              <ActionButton label="Übernahme abbrechen" disabled={isLoading} onPress={() => void cancelLegacyLink?.()} />
            ) : beginLegacyLink ? (
              <ActionButton label="Ich hatte schon mal einen Account" disabled={!!configError || isLoading}
                onPress={() => void beginLegacyLink()} />
            ) : null)}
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
  actionButtonPressed: {
    opacity: 0.88,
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
