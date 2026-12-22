import React from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { PageButton, PageCard } from '@/components/page-shell';
import { BuddyColors } from '@/constants/theme';
import { HttpStatusError, type NewsletterConsentPlace } from '@/lib/api';
import { useNewsletterConsent } from '@/lib/newsletter-consent';

const SWITCH_LABEL = 'Newsletter per E-Mail erlauben';

/** Voluntary newsletter consent. The switch only ever shows the state confirmed by the server. */
export function NewsletterConsentCard({ place }: { place: NewsletterConsentPlace }) {
  const { consent, isOffline, loadFailed, reload, isSaving, change, saveError, justWithdrawn } = useNewsletterConsent(place);
  // Onboarding stays free of load errors about something optional; a failed change must stay visible.
  if (place === 'onboarding' && !consent?.text && !saveError) return null;

  const status = saveError
    ? null
    : isSaving
      ? 'Wird gespeichert…'
      : consent?.granted
        ? `Zugestimmt am ${new Date(consent.grantedAt ?? '').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}. Zum Widerrufen schaltest du den Schalter aus.`
        : justWithdrawn ? 'Deine Einwilligung ist widerrufen.' : null;

  return (
    <PageCard>
      <Text accessibilityRole="header" style={styles.title}>Newsletter (freiwillig)</Text>
      {consent?.text ? <>
        <Text style={styles.text}>{consent.text}</Text>
        <View style={styles.row}>
          <Text style={styles.label}>{SWITCH_LABEL}</Text>
          <Switch
            accessibilityLabel={SWITCH_LABEL}
            disabled={isSaving}
            onValueChange={change}
            thumbColor={BuddyColors.onPrimary}
            trackColor={{ false: BuddyColors.inputBorderStrong, true: BuddyColors.primary }}
            value={consent.granted}
            // react-native-web draws a small switch and its own thumb color while on.
            {...(Platform.OS === 'web' ? { activeThumbColor: BuddyColors.onPrimary, style: styles.webSwitch } : {})}
          />
        </View>
      </> : (
        <Text style={styles.text}>
          {isOffline ? 'Deine Einstellung zum Newsletter siehst und änderst du mit einer Internetverbindung.'
            : loadFailed ? 'Deine Einstellung zum Newsletter konnte nicht geladen werden.'
            : consent ? 'Für dein Konto ist keine E-Mail-Adresse hinterlegt.'
            : 'Deine Einstellung wird geladen…'}
        </Text>
      )}
      {loadFailed ? <PageButton label="Erneut laden" onPress={reload} variant="secondary" /> : null}
      <Text accessibilityLiveRegion="polite" style={status ? styles.hint : styles.empty}>{status}</Text>
      {saveError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {saveError instanceof HttpStatusError && saveError.status === 409
            ? saveError.message
            : consent
              ? 'Deine Änderung wurde nicht gespeichert. Bitte versuche es noch einmal.'
              : 'Deine Änderung wurde nicht bestätigt. Bitte prüfe die Einstellung noch einmal.'}
        </Text>
      ) : null}
    </PageCard>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: '#263127' },
  text: { fontSize: 14, lineHeight: 21, color: BuddyColors.body },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  label: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: BuddyColors.titleText },
  webSwitch: { width: 56, height: 28 },
  hint: { fontSize: 13, lineHeight: 20, color: BuddyColors.hint },
  empty: { position: 'absolute' },
  error: { fontSize: 13, lineHeight: 20, color: BuddyColors.error },
});
