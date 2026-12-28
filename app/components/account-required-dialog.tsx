import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { AppleSignInButton } from '@/components/apple-sign-in-button';
import { PageButton } from '@/components/page-shell';
import { ProviderLogo, providerName } from '@/components/provider-logo';
import { DialogCard, MotionButton } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { APPLE_PROVIDER } from '@/lib/apple-auth';

/** Asks guests for an account, e.g. before saving; new users are pointed to registering first. */
export function AccountRequiredDialog({
  visible,
  onClose,
  onChoose,
  title = 'Zum Speichern ist ein Konto erforderlich',
  copy = 'Mit einem kostenlosen Konto landet diese Runde in „Meine Touren“. Deine Planung bleibt erhalten.',
  onContinueWithout,
  providers = [],
  onProvider,
  providerBusy = false,
  error,
}: {
  visible: boolean;
  onClose: () => void;
  onChoose: (mode: 'signup' | 'login') => void;
  title?: string;
  copy?: string;
  // Offers going on without an account as a third, quiet choice.
  onContinueWithout?: () => void;
  // Social sign-in right from the dialog; it registers or signs in alike.
  providers?: readonly string[];
  onProvider?: (provider: string) => void;
  providerBusy?: boolean;
  error?: string | null;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const social = providers.length > 0 && !!onProvider;
  return (
    <Modal animationType="none" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Hinweis schließen" onPress={onClose} style={styles.backdrop} />
        <DialogCard accessibilityViewIsModal style={styles.card}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Pressable accessibilityLabel="Hinweis schließen" accessibilityRole="button" onPress={onClose} style={styles.close}>
              <Feather name="x" size={18} color={colors.ink('#1e2a1e')} />
            </Pressable>
          </View>
          <Text style={styles.copy}>{copy}</Text>
          {social ? providers.map((provider) => provider === APPLE_PROVIDER ? (
            <AppleSignInButton key={provider} disabled={providerBusy} onPress={() => onProvider?.(provider)} type="CONTINUE" />
          ) : (
            <MotionButton
              key={provider}
              accessibilityRole="button"
              accessibilityState={{ disabled: providerBusy }}
              disabled={providerBusy}
              onPress={() => onProvider?.(provider)}
              style={[styles.providerButton, providerBusy && styles.disabled]}>
              <View style={styles.providerLogo}><ProviderLogo provider={provider} /></View>
              <Text style={styles.providerLabel}>{`Mit ${providerName(provider)} fortfahren`}</Text>
            </MotionButton>
          )) : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <PageButton label={social ? 'Mit E-Mail registrieren' : 'Registrieren'} onPress={() => onChoose('signup')} />
          <PageButton label="Ich habe schon ein Konto" variant="secondary" onPress={() => onChoose('login')} />
          {onContinueWithout ? (
            <Pressable accessibilityRole="button" onPress={onContinueWithout} style={styles.quiet}>
              <Text style={styles.quietLabel}>Ohne Konto weiter</Text>
            </Pressable>
          ) : null}
          {social ? (
            <Text style={styles.privacy}>Dein Profilname und Profilbild sind für andere angemeldete Nutzer auffindbar.</Text>
          ) : null}
        </DialogCard>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', paddingHorizontal: 20 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(46, 58, 46, 0.35)' },
  card: {
    alignSelf: 'center', width: '100%', maxWidth: 520, gap: 14, padding: 20,
    backgroundColor: colors.fill('#ffffff'), borderRadius: 22,
    shadowColor: '#141E14', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 8,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, color: colors.ink('#1e2a1e'), fontFamily: Fonts.serif, fontSize: 21, lineHeight: 26 },
  close: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill('#f0e9dd') },
  copy: { color: colors.ink('#667466'), fontFamily: Fonts.sans, fontSize: 15, lineHeight: 22 },
  providerButton: {
    minHeight: 52, borderRadius: 18, borderWidth: 2, borderColor: colors.buddy.accent, backgroundColor: colors.fill('#ffffff'),
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16,
  },
  providerLogo: { width: 28, alignItems: 'center', justifyContent: 'center' },
  providerLabel: { flex: 1, color: colors.buddy.accent, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center', marginRight: 28 },
  disabled: { opacity: 0.55 },
  error: { color: colors.ink('#8a2d1f'), fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18 },
  privacy: { color: colors.ink('#667466'), fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17 },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  quietLabel: { color: colors.ink('#2e6b4b'), fontFamily: Fonts.sans, fontSize: 15 },
}));
