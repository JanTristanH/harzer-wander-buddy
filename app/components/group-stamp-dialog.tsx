import { IconSwap } from '@/components/ui/feedback';
import { DialogCard, MotionButton } from '@/components/ui/motion';
import { publishStampingSuccess } from '@/lib/stamping-feedback';
import { triggerHaptic } from '@/lib/haptics-preferences';
import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { FriendAvatar } from '@/components/friends-list';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import * as api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useHikingGroup } from '@/lib/hiking-group';
import { isNetworkUnavailableError } from '@/lib/offline-write';
import { invalidateVisitQueries } from '@/lib/query-invalidation';
import { showConfirmedVisit } from '@/lib/visit-count-cache';

export type GroupStampDialogProps = {
  visible: boolean;
  stampId: string;
  stampName: string;
  includeCurrentUser: boolean;
  currentUserAlreadyStamped: boolean;
  onClose: () => void;
  onSuccess: () => void;
};

type StampForGroupPayload = {
  stampId: string;
  friendIds: string[];
  includeCurrentUser: boolean;
};

type GroupStampApi = typeof api & {
  stampForGroup: (
    accessToken: string,
    payload: StampForGroupPayload
  ) => Promise<unknown>;
};

const groupStampApi = api as GroupStampApi;

const AUTH_ERROR_MESSAGE =
  'Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.';
const OFFLINE_ERROR_MESSAGE =
  'Du bist offline. Gruppenstempeln ist nur mit Internetverbindung möglich.';
const GENERIC_ERROR_MESSAGE =
  'Der Gruppenstempel konnte nicht gespeichert werden. Bitte versuche es erneut.';

export function GroupStampDialog({
  visible,
  stampId,
  stampName,
  includeCurrentUser,
  currentUserAlreadyStamped,
  onClose,
  onSuccess,
}: GroupStampDialogProps) {
  const colors = useTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const {
    accessToken,
    currentUserProfile,
    canPerformWrites,
    isAuthenticated,
    isOffline,
    logout,
  } = useAuth();
  const { isLoading: isLoadingFriends, isLoadingBooklets, loadBooklets, members, selectedFriendIds } = useHikingGroup();
  const isLoading = isLoadingFriends || isLoadingBooklets;
  const [selectedStampFriendIds, setSelectedStampFriendIds] = useState<string[]>([]);
  const [shouldIncludeCurrentUser, setShouldIncludeCurrentUser] = useState(false);
  const [isInitializedForOpen, setIsInitializedForOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const allowedFriendIds = useMemo(
    () =>
      new Set(
        members
          .filter((member) => member.isAllowedToStampForFriend)
          .map((member) => member.id)
      ),
    [members]
  );

  useEffect(() => {
    if (visible) loadBooklets();
  }, [loadBooklets, visible]);

  useEffect(() => {
    if (!visible) {
      setIsInitializedForOpen(false);
      setErrorMessage(null);
      return;
    }

    if (isLoading || isInitializedForOpen) {
      return;
    }

    setSelectedStampFriendIds(
      selectedFriendIds.filter((friendId) => allowedFriendIds.has(friendId))
    );
    setShouldIncludeCurrentUser(
      includeCurrentUser && !currentUserAlreadyStamped
    );
    setErrorMessage(null);
    setIsInitializedForOpen(true);
  }, [
    allowedFriendIds,
    currentUserAlreadyStamped,
    includeCurrentUser,
    isInitializedForOpen,
    isLoading,
    selectedFriendIds,
    visible,
  ]);

  useEffect(() => {
    if (!visible || !isInitializedForOpen) {
      return;
    }

    setSelectedStampFriendIds((currentIds) =>
      currentIds.filter((friendId) => allowedFriendIds.has(friendId))
    );
  }, [allowedFriendIds, isInitializedForOpen, visible]);

  const toggleStampFriend = useCallback(
    (friendId: string) => {
      if (!allowedFriendIds.has(friendId)) {
        return;
      }

      setSelectedStampFriendIds((currentIds) =>
        currentIds.includes(friendId)
          ? currentIds.filter((currentId) => currentId !== friendId)
          : [...currentIds, friendId]
      );
      setErrorMessage(null);
    },
    [allowedFriendIds]
  );

  const closeDialog = useCallback(() => {
    if (!isSubmitting) {
      onClose();
    }
  }, [isSubmitting, onClose]);

  const canSubmit =
    isInitializedForOpen &&
    !isLoading &&
    !isSubmitting &&
    stampId.trim().length > 0 &&
    (selectedStampFriendIds.length > 0 || shouldIncludeCurrentUser);

  const confirmGroupStamp = useCallback(async () => {
    if (
      (selectedStampFriendIds.length === 0 && !shouldIncludeCurrentUser) ||
      isSubmitting
    ) {
      return;
    }

    setErrorMessage(null);

    if (!isAuthenticated || !accessToken) {
      setErrorMessage(AUTH_ERROR_MESSAGE);
      return;
    }

    if (isOffline || !canPerformWrites) {
      setErrorMessage(OFFLINE_ERROR_MESSAGE);
      return;
    }

    setIsSubmitting(true);
    try {
      const send = groupStampApi.stampForGroupWithFeedback ?? groupStampApi.stampForGroup;
      const result = await send(accessToken, {
        stampId,
        friendIds: selectedStampFriendIds,
        includeCurrentUser: shouldIncludeCurrentUser,
      });
      void triggerHaptic('success');
      if (currentUserProfile?.id) {
        const raw = typeof result === 'string' ? result : (result as { value?: unknown })?.value;
        let confirmed: { eventId?: string; ownVisitIds?: string[]; friendVisitCount?: number } = {};
        try { if (typeof raw === 'string') confirmed = JSON.parse(raw); } catch { /* Older backend: no personal progress claim. */ }
        publishStampingSuccess({ owner: currentUserProfile.id,
          eventId: confirmed.eventId ?? `group-${Date.now()}`,
          visitIds: confirmed.ownVisitIds ?? [],
          friendVisitCount: confirmed.friendVisitCount ?? selectedStampFriendIds.length,
        });
      }
      if (shouldIncludeCurrentUser && currentUserProfile?.id) {
        showConfirmedVisit(queryClient, currentUserProfile.id, stampId);
      }
      // The stamp is saved: do not keep the dialog open for the reload. A failed reload is no failed stamp.
      invalidateVisitQueries(queryClient).catch(() => undefined);
      onSuccess();
      onClose();
    } catch (nextError) {
      void triggerHaptic('error');
      if (
        isOffline ||
        isNetworkUnavailableError(nextError) ||
        nextError instanceof TypeError
      ) {
        setErrorMessage(OFFLINE_ERROR_MESSAGE);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        setErrorMessage(AUTH_ERROR_MESSAGE);
        await logout();
        onClose();
        return;
      }

      setErrorMessage(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSubmitting(false);
    }
  }, [
    accessToken,
    currentUserProfile?.id,
    canPerformWrites,
    isAuthenticated,
    isOffline,
    isSubmitting,
    logout,
    onClose,
    onSuccess,
    queryClient,
    selectedStampFriendIds,
    shouldIncludeCurrentUser,
    stampId,
  ]);

  return (
    <Modal
      animationType="none"
      onRequestClose={closeDialog}
      transparent
      visible={visible}>
      <View style={styles.modalOverlay} testID="group-stamp-dialog">
        <Pressable
          accessibilityLabel="Gruppenstempel schließen"
          disabled={isSubmitting}
          onPress={closeDialog}
          style={styles.modalBackdrop}
          testID="group-stamp-backdrop"
        />
        <DialogCard accessibilityViewIsModal style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeading}>
              <Text style={styles.modalTitle}>Für Gruppe stempeln</Text>
              <Text style={styles.stampName}>{stampName || 'Stempelstelle'}</Text>
            </View>
            <Pressable
              accessibilityLabel="Gruppenstempel schließen"
              accessibilityRole="button"
              disabled={isSubmitting}
              onPress={closeDialog}
              style={({ pressed }) => [
                styles.closeButton,
                isSubmitting && styles.buttonDisabled,
                pressed && !isSubmitting && styles.pressed,
              ]}
              testID="group-stamp-close">
              <Feather color={colors.ink('#1e2a1e')} name="x" size={17} />
            </Pressable>
          </View>

          <Text style={styles.description}>
            Wähle deine weiteren Hefte und Freunde aus, die dir erlaubt haben, für sie zu stempeln.
          </Text>

          {isLoading ? (
            <View style={styles.statusWrap} testID="group-stamp-loading">
              <ActivityIndicator color={colors.ink('#2e6b4b')} size="small" />
              <Text style={styles.statusText}>Berechtigungen werden geladen …</Text>
            </View>
          ) : members.length === 0 ? (
            <Text style={styles.emptyText}>
              Du hast noch keine bestätigten Freunde oder weiteren Hefte.
            </Text>
          ) : (
            <ScrollView
              contentContainerStyle={styles.membersList}
              showsVerticalScrollIndicator={false}
              style={styles.membersScroll}>
              {members.map((member, index) => {
                const isAllowed = allowedFriendIds.has(member.id);
                const isSelected = selectedStampFriendIds.includes(member.id);
                return (
                  <Pressable
                    accessibilityLabel={
                      isAllowed
                        ? `${member.name} ${
                            isSelected ? 'nicht mitstempeln' : 'mitstempeln'
                          }`
                        : `${member.name}, keine Stempelberechtigung`
                    }
                    accessibilityRole="checkbox"
                    accessibilityState={{
                      checked: isSelected,
                      disabled: !isAllowed,
                    }}
                    disabled={!isAllowed || isSubmitting}
                    key={member.id}
                    onPress={() => toggleStampFriend(member.id)}
                    style={({ pressed }) => [
                      styles.memberRow,
                      isSelected && styles.memberRowSelected,
                      !isAllowed && styles.memberRowDisabled,
                      pressed && isAllowed && styles.pressed,
                    ]}
                    testID={`group-stamp-friend-${member.id}`}>
                    <FriendAvatar
                      image={member.picture}
                      index={index}
                      name={member.name}
                      radius={18}
                      size={42}
                    />
                    <View style={styles.memberCopy}>
                      <Text
                        style={[
                          styles.memberName,
                          !isAllowed && styles.textDisabled,
                        ]}>
                        {member.name}
                      </Text>
                      <Text
                        style={[
                          styles.memberMeta,
                          !isAllowed && styles.textDisabled,
                        ]}>
                        {member.booklet === 'own'
                          ? 'Dein Heft'
                          : isAllowed
                          ? 'Darf von dir gestempelt werden'
                          : 'Keine Stempelberechtigung'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        isSelected && styles.checkboxSelected,
                        !isAllowed && styles.checkboxDisabled,
                      ]}>
                      <IconSwap
                        color={isAllowed ? colors.ink('#ffffff') : colors.ink('#98a398')}
                        name={isSelected ? 'check' : isAllowed ? null : 'lock'}
                        size={isAllowed ? 15 : 13}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <Pressable
            accessibilityLabel={
              currentUserAlreadyStamped
                ? 'Für mich erneut stempeln'
                : 'Für mich stempeln'
            }
            accessibilityRole="checkbox"
            accessibilityState={{
              checked: shouldIncludeCurrentUser,
              disabled: isSubmitting,
            }}
            disabled={isSubmitting}
            onPress={() => {
              setShouldIncludeCurrentUser((currentValue) => !currentValue);
              setErrorMessage(null);
            }}
            style={({ pressed }) => [
              styles.selfRow,
              pressed && !isSubmitting && styles.pressed,
            ]}
            testID="group-stamp-include-current-user">
            <View
              style={[
                styles.checkbox,
                shouldIncludeCurrentUser && styles.checkboxSelected,
              ]}>
              <IconSwap color={colors.ink('#ffffff')} name={shouldIncludeCurrentUser ? 'check' : null} size={15} />
            </View>
            <View style={styles.memberCopy}>
              <Text
                style={styles.selfLabel}>
                {currentUserAlreadyStamped ? 'Für mich erneut stempeln' : 'Für mich stempeln'}
              </Text>
              {currentUserAlreadyStamped ? (
                <Text style={styles.memberMeta}>
                  Du hast hier bereits gestempelt. Die Auswahl erzeugt einen weiteren Besuch.
                </Text>
              ) : null}
            </View>
          </Pressable>

          {errorMessage ? (
            <Text
              accessibilityRole="alert"
              style={styles.errorText}
              testID="group-stamp-error">
              {errorMessage}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <MotionButton
              accessibilityLabel="Gruppenstempel abbrechen"
              accessibilityRole="button"
              disabled={isSubmitting}
              onPress={closeDialog}
              style={[
                styles.secondaryButton,
                isSubmitting && styles.buttonDisabled,
              ]}
              testID="group-stamp-cancel">
              <Text style={styles.secondaryButtonLabel}>Abbrechen</Text>
            </MotionButton>
            <MotionButton
              accessibilityLabel="Ausgewählte Gruppe stempeln"
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit }}
              disabled={!canSubmit}
              onPress={() => void confirmGroupStamp()}
              style={[
                styles.primaryButton,
                !canSubmit && styles.primaryButtonDisabled,
              ]}
              testID="group-stamp-confirm">
              {isSubmitting ? (
                <ActivityIndicator color={colors.ink('#f5f3ee')} size="small" />
              ) : (
                <Text
                  style={[
                    styles.primaryButtonLabel,
                    !canSubmit && styles.primaryButtonLabelDisabled,
                  ]}>
                  Gruppe stempeln
                </Text>
              )}
            </MotionButton>
          </View>
        </DialogCard>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  modalOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(30, 42, 30, 0.42)',
  },
  modalCard: {
    alignSelf: 'center',
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 22,
    maxHeight: '86%',
    maxWidth: 520,
    paddingHorizontal: 18,
    paddingVertical: 18,
    shadowColor: '#141E14',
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
  },
  modalHeading: {
    flex: 1,
    gap: 3,
  },
  modalTitle: {
    color: colors.ink('#1e2a1e'),
    fontFamily: Fonts.serif,
    fontSize: 21,
    lineHeight: 26,
  },
  stampName: {
    color: colors.ink('#2e6b4b'),
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  closeButton: {
    alignItems: 'center',
    backgroundColor: colors.fill('#f0e9dd'),
    borderRadius: 9,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  description: {
    color: colors.ink('#667466'),
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
    marginTop: 10,
  },
  statusWrap: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 24,
  },
  statusText: {
    color: colors.ink('#667466'),
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  emptyText: {
    color: colors.ink('#667466'),
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 8,
    paddingVertical: 20,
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
  memberRowDisabled: {
    backgroundColor: colors.fill('#f3f4f1'),
    opacity: 0.72,
  },
  memberCopy: {
    flex: 1,
  },
  memberName: {
    color: colors.ink('#1e2a1e'),
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  memberMeta: {
    color: colors.ink('#6b7a6b'),
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  checkbox: {
    alignItems: 'center',
    borderColor: colors.line('#96a296'),
    borderRadius: 7,
    borderWidth: 1.5,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  checkboxSelected: {
    backgroundColor: colors.fill('#2e6b4b'),
    borderColor: colors.line('#2e6b4b'),
  },
  checkboxDisabled: {
    backgroundColor: colors.fill('#eaeeea'),
    borderColor: colors.line('#c8d0c8'),
  },
  selfRow: {
    alignItems: 'center',
    backgroundColor: colors.fill('#eef4ee'),
    borderRadius: 15,
    flexDirection: 'row',
    gap: 11,
    marginTop: 13,
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  selfLabel: {
    color: colors.ink('#1e2a1e'),
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  textDisabled: {
    color: colors.ink('#879287'),
  },
  errorText: {
    backgroundColor: colors.fill('#fff1ee'),
    borderRadius: 12,
    color: colors.ink('#a33d2f'),
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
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
    minHeight: 48,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  secondaryButtonLabel: {
    color: colors.ink('#2e6b4b'),
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.fill('#2e6b4b'),
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 134,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  primaryButtonDisabled: {
    backgroundColor: colors.fill('#cfd8cf'),
  },
  primaryButtonLabel: {
    color: colors.ink('#f5f3ee'),
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  primaryButtonLabelDisabled: {
    color: colors.ink('#778277'),
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.86,
  },
}));
