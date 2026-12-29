import React from 'react';
import { Platform, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { PageButton, PageCard } from '@/components/page-shell';
import { SkeletonBlock } from '@/components/skeleton';
import { ThemeSwitch } from '@/components/ui/theme-switch';
import { OnImage } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useNewsletterConsent } from '@/lib/newsletter-consent';

const SWITCH_LABEL = 'Newsletter per E-Mail';

// Never shown and not the consent itself, which always comes from the server: these only reserve
// the height the loaded card needs at the current width and font size.
const RESERVED_STATUS = 'Zugestimmt am 30. September 2026';
const RESERVED_TEXT = 'Ja, Harzer Wanderbuddy darf mir den Newsletter mit Informationen und Werbung zur App per E-Mail an vorname.nachname@beispiel-adresse.de schicken. Meine Einwilligung ist freiwillig und keine Voraussetzung für die Nutzung der App. Ich kann sie jederzeit in meinem Profil unter „Einstellungen“ oder per E-Mail an info@harzer-wander-buddy.de widerrufen.';

/** Takes at least the height of `reserve`, so its content can change without moving the page. */
function Reserved({ reserve, style, children }: React.PropsWithChildren<{ reserve: string; style: StyleProp<TextStyle> }>) {
  const styles = useStyles();
  return (
    <View style={styles.reserved}>
      <Text accessibilityElementsHidden aria-hidden importantForAccessibility="no" style={[style, styles.reserve]}>{reserve}</Text>
      <View style={styles.overReserve}>{children}</View>
    </View>
  );
}

/**
 * Voluntary newsletter consent in the profile. The last known state shows right away and corrects
 * itself; the switch stays locked until the server confirmed the state.
 */
export function NewsletterConsentCard() {
  const colors = useTheme();
  const styles = useStyles();
  const { consent, lastKnown, text, isOffline, loadFailed, reload, isSaving, change, saveError, justWithdrawn } = useNewsletterConsent('profile');
  const isLoading = !consent && !isOffline && !loadFailed;
  const shown = consent ?? (isLoading ? lastKnown : null);

  const status = isSaving
    ? 'Wird gespeichert…'
    : shown?.granted
      ? `Zugestimmt am ${new Date(shown.grantedAt ?? '').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}`
      : justWithdrawn && !saveError ? 'Deine Einwilligung ist widerrufen.'
      : isLoading && !shown ? 'Wird geladen…' : 'Freiwillig';

  return (
    <PageCard>
      {/* The switch comes first so that its state is visible without scrolling. */}
      <View style={styles.row}>
        <View style={styles.labels}>
          <Text style={styles.label}>{SWITCH_LABEL}</Text>
          <Reserved reserve={RESERVED_STATUS} style={styles.hint}>
            <Text accessibilityLiveRegion="polite" style={styles.hint}>{status}</Text>
          </Reserved>
        </View>
        <View style={styles.switchSlot}>
          {shown?.text || (isLoading && !shown) ? (
            <ThemeSwitch
              accessibilityLabel={SWITCH_LABEL}
              disabled={isSaving || !consent}
              onValueChange={(granted) => void change(granted)}
              thumbColor={OnImage}
              trackColor={{ false: colors.buddy.inputBorderStrong, true: colors.buddy.primary }}
              value={shown?.granted ?? false}
              // react-native-web draws a small switch and its own thumb color while on.
              {...(Platform.OS === 'web' ? { activeThumbColor: OnImage, style: styles.webSwitch } : {})}
            />
          ) : null}
        </View>
      </View>
      {saveError ? (
        <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text>
      ) : null}
      <Reserved reserve={RESERVED_TEXT} style={styles.text}>
        {isLoading && !text ? (
          <View style={styles.loading}>
            <SkeletonBlock />
            <SkeletonBlock />
            <SkeletonBlock width="70%" />
          </View>
        ) : (
          <Text style={styles.text}>
            {isOffline ? 'Deine Einstellung zum Newsletter siehst und änderst du mit einer Internetverbindung.'
              : loadFailed ? 'Deine Einstellung zum Newsletter konnte nicht geladen werden.'
              : text ?? 'Für dein Konto ist keine E-Mail-Adresse hinterlegt.'}
          </Text>
        )}
        {loadFailed ? <PageButton label="Erneut laden" onPress={reload} variant="secondary" /> : null}
      </Reserved>
    </PageCard>
  );
}

const useStyles = themedStyles((colors) => ({
  text: { fontSize: 14, lineHeight: 21, color: colors.buddy.body },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  labels: { flex: 1 },
  label: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.buddy.titleText },
  // Fits the switch of every platform.
  switchSlot: { width: 64, minHeight: 48, alignItems: 'flex-end', justifyContent: 'center' },
  webSwitch: { width: 56, height: 28 },
  hint: { fontSize: 13, lineHeight: 20, color: colors.buddy.hint },
  error: { fontSize: 13, lineHeight: 20, color: colors.buddy.error },
  reserved: { flexDirection: 'row', alignItems: 'flex-start' },
  reserve: { width: '100%', flexShrink: 0, opacity: 0, userSelect: 'none' },
  overReserve: { width: '100%', flexShrink: 0, marginLeft: '-100%', gap: 16 },
  loading: { gap: 10, paddingTop: 4 },
}));
