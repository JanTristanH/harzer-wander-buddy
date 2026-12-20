import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { PageButton } from '@/components/page-shell';
import { DialogCard } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';

/** Asks guests for an account before saving; new users are pointed to registering first. */
export function AccountRequiredDialog({
  visible,
  onClose,
  onChoose,
}: {
  visible: boolean;
  onClose: () => void;
  onChoose: (mode: 'signup' | 'login') => void;
}) {
  return (
    <Modal animationType="none" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Hinweis schließen" onPress={onClose} style={styles.backdrop} />
        <DialogCard accessibilityViewIsModal style={styles.card}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>Zum Speichern ist ein Konto erforderlich</Text>
            <Pressable accessibilityLabel="Hinweis schließen" accessibilityRole="button" onPress={onClose} style={styles.close}>
              <Feather name="x" size={18} color="#1E2A1E" />
            </Pressable>
          </View>
          <Text style={styles.copy}>
            Mit einem kostenlosen Konto landet diese Runde in „Meine Touren“. Deine Planung bleibt erhalten.
          </Text>
          <PageButton label="Registrieren" onPress={() => onChoose('signup')} />
          <PageButton label="Ich habe schon ein Konto" variant="secondary" onPress={() => onChoose('login')} />
        </DialogCard>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', paddingHorizontal: 20 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(46, 58, 46, 0.35)' },
  card: {
    alignSelf: 'center', width: '100%', maxWidth: 520, gap: 14, padding: 20,
    backgroundColor: '#FFFFFF', borderRadius: 22,
    shadowColor: '#141E14', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 8,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, color: '#1E2A1E', fontFamily: Fonts.serif, fontSize: 21, lineHeight: 26 },
  close: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0E9DD' },
  copy: { color: '#667466', fontFamily: Fonts.sans, fontSize: 15, lineHeight: 22 },
});
