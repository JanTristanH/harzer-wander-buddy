import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PageButton } from '@/components/page-shell';
import { OrDivider, ProviderButtons } from '@/components/provider-buttons';
import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { DialogCard } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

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
  const insets = useSafeAreaInsets();
  const social = providers.length > 0 && !!onProvider;
  return (
    <Modal animationType="none" onRequestClose={onClose} transparent visible={visible}>
      <View style={[styles.overlay, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <DialogBackdrop />
        <Pressable accessibilityLabel="Hinweis schließen" onPress={onClose} style={StyleSheet.absoluteFill} />
        <DialogCard accessibilityViewIsModal style={styles.card}>
          <View style={styles.header}>
            {/* The title stays put while the options scroll, so it must leave room for them at very large text sizes. */}
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={styles.title}>{title}</Text>
            <Pressable accessibilityLabel="Hinweis schließen" accessibilityRole="button" onPress={onClose} style={styles.close}>
              <Feather name="x" size={18} color={colors.ink('#1e2a1e')} />
            </Pressable>
          </View>
          <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.content} style={styles.scroll}>
            <Text style={styles.copy}>{copy}</Text>
            {social ? (
              <>
                <ProviderButtons action="continue" disabled={providerBusy} onProvider={onProvider} providers={providers} />
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                <OrDivider />
              </>
            ) : error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <PageButton label={social ? 'Mit E-Mail registrieren' : 'Registrieren'} onPress={() => onChoose('signup')} />
            <Pressable accessibilityRole="button" onPress={() => onChoose('login')} style={styles.quiet}>
              <Text style={styles.quietLabel}>Ich habe schon ein Konto</Text>
            </Pressable>
            {onContinueWithout ? (
              <Pressable accessibilityRole="button" onPress={onContinueWithout} style={styles.quiet}>
                <Text style={styles.quietLabel}>Ohne Konto weiter</Text>
              </Pressable>
            ) : null}
            {social ? (
              <Text style={styles.privacy}>Dein Profilname und Profilbild sind für andere angemeldete Nutzer auffindbar.</Text>
            ) : null}
          </ScrollView>
        </DialogCard>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', paddingHorizontal: 20 },
  card: {
    alignSelf: 'center', width: '100%', maxWidth: 520, maxHeight: '100%', gap: 14, padding: 20,
    ...dialogSurface(colors), borderRadius: 22,
    shadowColor: '#141E14', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 8,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, color: colors.ink('#1e2a1e'), fontFamily: Fonts.serif, fontSize: 21, lineHeight: 26 },
  close: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill('#f0e9dd') },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 14 },
  copy: { color: colors.ink('#667466'), fontFamily: Fonts.sans, fontSize: 15, lineHeight: 22 },
  error: { color: colors.ink('#8a2d1f'), fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18 },
  privacy: { color: colors.ink('#667466'), fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17 },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  quietLabel: { color: colors.ink('#2e6b4b'), fontFamily: Fonts.sans, fontSize: 15, textAlign: 'center' },
}));
