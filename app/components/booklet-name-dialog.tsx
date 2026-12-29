import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Text, TextInput, View } from 'react-native';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { PageButton } from '@/components/page-shell';
import { DialogCard } from '@/components/ui/motion';
import { ThemeSwitch } from '@/components/ui/theme-switch';
import { Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

const NAME_MAX_LENGTH = 60;

/** Names a new booklet or renames an existing one. The input stays when saving fails. */
export function BookletNameDialog({ initialName, canBePrimary = true, onCancel, onSave }: {
  /** Set when renaming; a new booklet can also become the primary one. */
  initialName?: string;
  /** False where a new primary booklet makes no sense, such as for a companion. */
  canBePrimary?: boolean;
  onCancel: () => void;
  onSave: (name: string, isPrimary: boolean) => Promise<void>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const renaming = initialName !== undefined;
  const [name, setName] = useState(initialName ?? '');
  const [isPrimary, setIsPrimary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = name.trim();

  async function save() {
    setBusy(true);
    setError('');
    try {
      await onSave(trimmed, isPrimary);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Speichern fehlgeschlagen. Bitte erneut versuchen.');
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onCancel(); }}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <DialogBackdrop />
        <DialogCard accessibilityViewIsModal style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>{renaming ? 'Heft umbenennen' : 'Neues Heft'}</Text>
          <View style={styles.field}>
            <Text style={styles.label}>Name</Text>
            <TextInput accessibilityLabel="Name des Hefts" autoFocus editable={!busy} maxLength={NAME_MAX_LENGTH}
              onChangeText={setName} placeholder="z. B. Heft mit Mia" placeholderTextColor={colors.buddy.placeholder}
              style={styles.input} value={name} />
          </View>
          {renaming || !canBePrimary ? null : (
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={styles.label}>Als Primärheft verwenden</Text>
                <Text style={styles.hint}>Dein Fortschritt startet dann mit diesem Heft neu. Das bisherige Heft bleibt erhalten.</Text>
              </View>
              <ThemeSwitch accessibilityLabel="Als Primärheft verwenden" disabled={busy} onValueChange={setIsPrimary}
                trackColor={{ true: colors.buddy.primary }} value={isPrimary} />
            </View>
          )}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <PageButton disabled={busy} label="Abbrechen" onPress={onCancel} style={styles.action} variant="secondary" />
            <PageButton disabled={busy || !trimmed || trimmed === initialName} onPress={() => { void save(); }} style={styles.action}
              label={busy ? 'Wird gespeichert…' : renaming ? 'Speichern' : 'Anlegen'} />
          </View>
        </DialogCard>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, gap: 16, padding: 24, borderRadius: 22, ...dialogSurface(colors, colors.buddy.gradient[0]) },
  title: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34 },
  field: { gap: 6 },
  label: { color: colors.buddy.titleText, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  input: {
    minHeight: 52, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 16,
    backgroundColor: colors.buddy.input, color: colors.buddy.titleText, fontSize: 18,
  },
  switchRow: { minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchText: { flex: 1, gap: 4 },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  error: { color: colors.buddy.error, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1 },
}));
