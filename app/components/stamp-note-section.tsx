import React from 'react';
import {
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SectionCard } from '@/components/section-card';
import { themedStyles, useTheme } from '@/hooks/use-theme';

type StampNoteSectionProps = {
  syncStatus?: string;
  remoteNote?: string;
  onResolve?: (choice: 'local' | 'remote') => void;
  onRetry?: () => void;
  noteDraft: string;
  noteLength: number;
  maxLength: number;
  isSaving: boolean;
  isDirty: boolean;
  isTooLong: boolean;
  onChangeNote: (value: string) => void;
  onSave: () => void;
};

export function StampNoteSection({
  syncStatus, remoteNote, onResolve, onRetry,
  noteDraft,
  noteLength,
  maxLength,
  isSaving,
  isDirty,
  isTooLong,
  onChangeNote,
  onSave,
}: StampNoteSectionProps) {
  const colors = useTheme();
  const styles = useStyles();
  return (
      <SectionCard
        title="Meine Notiz"
        action={
          <View style={styles.noteActionSlot}>
            {isDirty || isSaving ? (
              <Pressable
                disabled={isSaving || isTooLong}
                onPress={onSave}
                style={({ pressed }) => [
                  styles.sectionAction,
                  (isSaving || isTooLong) && styles.actionDisabled,
                  pressed && !isSaving && !isTooLong && styles.sectionActionPressed,
                ]}>
                <Text style={styles.sectionActionLabel}>{isSaving ? 'Speichert...' : 'Speichern'}</Text>
              </Pressable>
            ) : null}
          </View>
        }>
        <View style={styles.noteInputContainer}>
          <TextInput
            editable={!isSaving}
            multiline
            onChangeText={onChangeNote}
            placeholder={'Deine persönliche Notiz zu diesem Stempel\n(z. B. Erinnerung, Tipp oder 3-stelliger Defektcode)'}
            placeholderTextColor={colors.ink('#667260')}
            style={styles.noteInput}
            textAlignVertical="top"
            value={noteDraft}
          />
        </View>

        {syncStatus ? <Text accessibilityLiveRegion="polite" style={styles.noteCountText}>{syncStatus}</Text> : null}
        {remoteNote !== undefined ? <View>
          <Text style={styles.noteCountText}>Andere Fassung: {remoteNote || '(leere Notiz)'}</Text>
          <Text style={styles.noteCountText}>Deine gespeicherte Fassung bleibt bis zur Auswahl erhalten.</Text>
          <Pressable accessibilityRole="button" disabled={isDirty || isSaving} onPress={() => onResolve?.('local')}>
            <Text style={styles.sectionActionLabel}>Meine gespeicherte Fassung übernehmen</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={isDirty || isSaving} onPress={() => onResolve?.('remote')}>
            <Text style={styles.sectionActionLabel}>Andere Fassung übernehmen</Text>
          </Pressable>
          {isDirty ? <Text style={styles.noteCountText}>Änderungen vor der Auswahl speichern.</Text> : null}
        </View> : null}
        {onRetry ? <Pressable accessibilityRole="button" onPress={onRetry}>
          <Text style={styles.sectionActionLabel}>Synchronisierung erneut versuchen</Text>
        </Pressable> : null}
        <View style={styles.noteMetaRow}>
          {isTooLong ? (
            <Text style={styles.noteErrorText}>Maximal {maxLength} Zeichen (nach trim()).</Text>
          ) : (
            <View />
          )}
          <Text style={[styles.noteCountText, isTooLong && styles.noteCountTextError]}>
            {noteLength}/{maxLength}
          </Text>
        </View>
      </SectionCard>
  );
}

const useStyles = themedStyles((colors) => ({
  sectionAction: {
    borderRadius: 999,
    backgroundColor: colors.app.actionSurface,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sectionActionPressed: {
    opacity: 0.82,
  },
  sectionActionLabel: {
    color: colors.app.primary,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  noteActionSlot: {
    minHeight: 28,
    justifyContent: 'center',
  },
  actionDisabled: {
    opacity: 0.5,
  },
  noteInputContainer: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#f9faf7'),
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noteInput: {
    minHeight: 92,
    color: colors.ink('#233023'),
    fontSize: 14,
    lineHeight: 20,
    padding: 0,
  },
  noteMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  noteErrorText: {
    color: colors.ink('#8a3d2f'),
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
  },
  noteCountText: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  noteCountTextError: {
    color: colors.ink('#8a3d2f'),
  },
}));
