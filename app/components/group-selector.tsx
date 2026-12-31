import Feather from '@expo/vector-icons/Feather';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { useControlGlass } from '@/components/control-glass';
import { ConfirmPulse, IconSwap } from '@/components/ui/feedback';
import { FriendAvatar } from '@/components/friends-list';
import { AppColors, Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { checkableKeyboardProps } from '@/lib/checkable-keyboard';
import { useAuth } from '@/lib/auth';
import { AddBookletRow } from '@/components/more-booklets-entry';
import { MAX_BOOKLETS } from '@/components/new-booklet-dialog';
import { useHikingGroup } from '@/lib/hiking-group';
import { GROUP_BOOKLET_PREFIX } from '@/lib/query-invalidation';
import { PROGRESS_UNAVAILABLE } from '@/lib/stamp-progress';

export type GroupSelectorProps = {
  testID?: string;
  glassBackground?: boolean;
  /** Matches square-cornered buttons beside it instead of the default pill. */
  cornerRadius?: number;
};

export function GroupSelector({ testID = 'group-selector-button', glassBackground = false, cornerRadius }: GroupSelectorProps) {
  const glass = useControlGlass();
  const showGlass = glassBackground && glass.enabled;
  const colors = useTheme();
  const styles = useStyles();
  const { isAuthenticated } = useAuth();
  const {
    clearGroup,
    isLoading,
    isLoadingBooklets,
    loadBooklets,
    members,
    selectedFriendIds,
    addFriend,
  } = useHikingGroup();
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [isVisible, setIsVisible] = useState(false);

  const closeSelector = useCallback(() => {
    setIsVisible(false);
  }, []);

  if (!isAuthenticated) {
    return null;
  }

  const selectionCount = selectedFriendIds.length;
  // The primary booklet is not a member, but counts towards the limit.
  const canAddBooklet = !isLoading && !isLoadingBooklets
    && members.filter((member) => member.booklet === 'own').length + 1 < MAX_BOOKLETS;
  const buttonAccessibilityLabel =
    selectionCount === 0
      ? 'Wandergruppe auswählen'
      : `Wandergruppe auswählen, ${selectionCount} ${
          selectionCount === 1 ? 'Mitglied ausgewählt' : 'Mitglieder ausgewählt'
        }`;

  return (
    <>
      <Pressable
        accessibilityLabel={buttonAccessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ expanded: isVisible }}
        onPress={() => { loadBooklets(); setDraftIds([...selectedFriendIds]); setIsVisible(true); }}
        style={({ pressed }) => [styles.trigger, showGlass && glass.style, showGlass && styles.glassBorder, cornerRadius != null && styles.borderless, cornerRadius != null && { borderRadius: cornerRadius }, pressed && styles.pressed]}
        testID={testID}>
        {showGlass && glass.background(cornerRadius ?? styles.trigger.borderRadius)}
        <Feather color={colors.app.primary} name="users" size={16} />
        <Text style={styles.triggerLabel}>Gruppe</Text>
        {selectionCount > 0 ? (
          <ConfirmPulse value={selectionCount} style={styles.countBadge}>
            <Text style={styles.countBadgeLabel}>{selectionCount + 1}</Text>
          </ConfirmPulse>
        ) : null}
      </Pressable>

      <Modal accessibilityLabel="Wandergruppe auswählen"
        animationType="fade"
        onRequestClose={closeSelector}
        transparent
        visible={isVisible}>
        <View style={styles.modalOverlay} testID="group-selector-modal">
        <DialogBackdrop />
          <Pressable
            accessibilityLabel="Gruppenauswahl schließen"
            onPress={closeSelector}
            style={StyleSheet.absoluteFill}
            testID="group-selector-backdrop"
          />
          <View
            accessibilityViewIsModal
            style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeading}>
                <Text style={styles.modalTitle}>Wandergruppe auswählen</Text>
                <Text style={styles.modalDescription}>
                  Wähle Freunde und weitere Hefte für gemeinsame Fortschritte aus. Du bist mit deinem Primärheft automatisch dabei.
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Gruppenauswahl schließen"
                accessibilityRole="button"
                onPress={closeSelector}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
                testID="group-selector-close">
                <Feather color={colors.app.text} name="x" size={17} />
              </Pressable>
            </View>

            {isLoading || isLoadingBooklets ? (
              <View style={styles.statusWrap} testID="group-selector-loading">
                <ActivityIndicator color={colors.app.primary} size="small" />
                <Text style={styles.statusText}>Gruppe wird geladen …</Text>
              </View>
            ) : members.length === 0 ? (
              <Text style={styles.emptyText}>
                Du hast noch keine bestätigten Freunde oder weiteren Hefte für deine Wandergruppe.
              </Text>
            ) : (
              <ScrollView
                contentContainerStyle={styles.membersList}
                showsVerticalScrollIndicator={false}
                style={styles.membersScroll}>
                {members.map((member, index) => {
                  const isSelected = draftIds.includes(member.id);
                  return (
                    <Pressable
                      accessibilityLabel={`${member.name} ${
                        isSelected ? 'aus der Wandergruppe entfernen' : 'zur Wandergruppe hinzufügen'
                      }`}
                      {...checkableKeyboardProps(() => setDraftIds((ids) => ids.includes(member.id) ? ids.filter((id) => id !== member.id) : [...ids, member.id]))}
                      accessible
                      accessibilityRole="checkbox"
                      aria-checked={isSelected}
                      accessibilityState={{ checked: isSelected }}
                      key={member.id}
                      onPress={() => setDraftIds((ids) => ids.includes(member.id) ? ids.filter((id) => id !== member.id) : [...ids, member.id])}
                      style={({ pressed }) => [
                        styles.memberRow,
                        isSelected && styles.memberRowSelected,
                        pressed && styles.pressed,
                      ]}
                      testID={`group-selector-friend-${member.id}`}>
                      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.memberContent}>
                        <FriendAvatar
                          image={member.picture}
                          name={member.name}
                          index={index}
                          radius={18}
                          size={42}
                        />
                        <View style={styles.memberCopy}>
                          <Text style={styles.memberName}>{member.name}</Text>
                          <Text style={styles.memberMeta}>
                            {member.booklet === 'own' ? 'Dein Heft · ' : member.booklet ? 'Weiteres Heft · ' : ''}{member.progressUnavailable ? PROGRESS_UNAVAILABLE : `${member.visitedCount} Stempel · ${member.completionPercent} %`}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.checkbox,
                            isSelected && styles.checkboxSelected,
                          ]}>
                          <IconSwap color={colors.app.surface} name={isSelected ? 'check' : null} size={15} />
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {canAddBooklet ? (
              <AddBookletRow onCreated={(id) => setDraftIds((ids) => [...ids, `${GROUP_BOOKLET_PREFIX}${id}`])} />
            ) : null}

            <View style={styles.actions}>
              <Pressable
                accessibilityLabel="Wandergruppe leeren"
                accessibilityRole="button"
                disabled={draftIds.length === 0}
                onPress={() => setDraftIds([])}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  draftIds.length === 0 && styles.buttonDisabled,
                  pressed && draftIds.length > 0 && styles.pressed,
                ]}
                testID="group-selector-clear">
                <Text
                  style={[
                    styles.secondaryButtonLabel,
                    draftIds.length === 0 && styles.buttonLabelDisabled,
                  ]}>
                  Auswahl leeren
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Gruppenauswahl übernehmen"
                accessibilityRole="button"
                onPress={() => { clearGroup(); draftIds.forEach((id) => addFriend(id)); closeSelector(); }}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                testID="group-selector-done">
                <Text style={styles.primaryButtonLabel}>Fertig</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  trigger: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.fill('#eef4ee'),
    borderColor: colors.line('#d3e1d4'),
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  glassBorder: { borderColor: 'transparent' },
  // Glass fills only the area inside the border, which makes the button look lower.
  borderless: { borderWidth: 0, paddingHorizontal: 12 },
  triggerLabel: {
    color: colors.app.textSecondary,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  countBadge: {
    alignItems: 'center',
    backgroundColor: colors.app.primary,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 20,
    minWidth: 20,
    paddingHorizontal: 5,
  },
  countBadgeLabel: {
    color: colors.app.surface,
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 14,
  },
  modalOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    alignSelf: 'center',
    ...dialogSurface(colors),
    borderRadius: 22,
    maxHeight: '82%',
    maxWidth: 520,
    paddingHorizontal: 18,
    paddingVertical: 18,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 28,
    width: '100%',
    elevation: 10,
  },
  modalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalHeading: {
    flex: 1,
    gap: 5,
  },
  modalTitle: {
    color: colors.app.text,
    fontFamily: Fonts.serif,
    fontSize: 21,
    lineHeight: 26,
  },
  modalDescription: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  closeButton: {
    alignItems: 'center',
    backgroundColor: colors.fill('#f0e9dd'),
    borderRadius: 9,
    height: Layout.touchTarget,
    justifyContent: 'center',
    width: Layout.touchTarget,
  },
  statusWrap: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  statusText: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  emptyText: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 8,
    paddingVertical: 24,
    textAlign: 'center',
  },
  membersList: {
    gap: 9,
    paddingBottom: 4,
  },
  membersScroll: {
    flexShrink: 1,
  },
  memberRow: {
    alignItems: 'center',
    backgroundColor: colors.fill('#f7f4ed'),
    borderColor: 'transparent',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 11,
    minHeight: 62,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  memberRowSelected: {
    backgroundColor: colors.fill('#eef7f0'),
    borderColor: colors.line('#9fc2a8'),
  },
  memberContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  memberCopy: {
    flex: 1,
  },
  memberName: {
    color: colors.app.text,
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  memberMeta: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  checkbox: {
    alignItems: 'center',
    borderColor: colors.buddy.inputBorderStrong,
    borderRadius: 7,
    borderWidth: 1.5,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  checkboxSelected: {
    backgroundColor: colors.app.primary,
    borderColor: colors.app.primary,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
    marginTop: 16,
  },
  secondaryButton: {
    alignItems: 'center',
    borderColor: colors.line('#cad5ca'),
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: Layout.touchTarget,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  secondaryButtonLabel: {
    color: colors.app.primary,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.app.primary,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: Layout.touchTarget,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  primaryButtonLabel: {
    color: colors.app.background,
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonLabelDisabled: {
    color: colors.ink('#879287'),
  },
  pressed: {
    opacity: 0.86,
  },
}));
