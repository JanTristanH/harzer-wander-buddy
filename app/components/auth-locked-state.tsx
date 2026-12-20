import Feather from '@expo/vector-icons/Feather';
import React, { type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BuddyIllustration } from '@/components/buddy-illustration';
import { BackButton, BuddyBackground, PageButton, useBuddyBack } from '@/components/page-shell';
import { AppColors, BuddyColors, Design, Fonts } from '@/constants/theme';

export function LockedGuestRows({
  body = 'Melde dich an, um diese Details freizuschalten.',
  ctaLabel = 'Anmelden',
  onSignIn,
}: {
  body?: string;
  ctaLabel?: string;
  onSignIn: () => void;
}) {
  return (
    <View style={styles.lockedRowsWrap}>
      <View style={styles.lockedOverlay}>
        <View style={styles.lockIcon}>
          <Feather color={AppColors.primary} name="lock" size={15} />
        </View>
        <Text style={styles.lockedText}>{body}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          onPress={onSignIn}
          style={({ pressed }) => [styles.signInButton, pressed && styles.signInButtonPressed]}>
          <Text style={styles.signInButtonLabel}>{ctaLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function SignInRequiredScreen({
  title,
  body,
  ctaLabel = 'Anmelden',
  onSignIn,
  previewAction,
  showBack = false,
  fallbackHref,
  footer,
}: {
  title: string;
  body: string;
  ctaLabel?: string;
  onSignIn: () => void;
  previewAction?: { label: string; onPress: () => void };
  /** Shows the round back button; use on pushed pages, not on tab roots. */
  showBack?: boolean;
  fallbackHref?: string;
  /** Extra content below the card, e.g. legal links. */
  footer?: ReactNode;
}) {
  const goBack = useBuddyBack(fallbackHref);
  return (
    <BuddyBackground bottomInset={false}>
      {showBack ? (
        <View style={styles.backRow}>
          <BackButton onPress={goBack} />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={[styles.screenContent, showBack && styles.screenContentWithBack]}>
        <View style={styles.screenCard}>
          <BuddyIllustration pose="telescope" style={styles.illustration} />
          <Text accessibilityRole="header" style={styles.screenTitle}>{title}</Text>
          <Text style={styles.screenBody}>{body}</Text>
          <View style={styles.actions}>
            <PageButton
              accessibilityLabel={ctaLabel}
              icon="log-in"
              label={ctaLabel}
              onPress={onSignIn}
              style={styles.actionButton}
            />
            {previewAction ? (
              <PageButton
                icon="compass"
                label={previewAction.label}
                onPress={previewAction.onPress}
                style={styles.actionButton}
                variant="secondary"
              />
            ) : null}
          </View>
        </View>
        {footer}
      </ScrollView>
    </BuddyBackground>
  );
}

const styles = StyleSheet.create({
  lockedRowsWrap: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 14,
  },
  lockedRows: {
    gap: 8,
    opacity: 0.38,
  },
  lockedRow: {
    minHeight: 58,
    borderRadius: 14,
    backgroundColor: Design.color.subtle,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockedRowCopy: {
    flex: 1,
    gap: 8,
  },
  lockedOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 8,
    gap: 12,
  },
  lockIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BuddyColors.selected,
  },
  lockedText: {
    color: '#445244',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
  },
  signInButton: {
    minHeight: Design.touch,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: AppColors.primary,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  signInButtonPressed: {
    opacity: 0.86,
  },
  signInButtonLabel: {
    color: AppColors.background,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  backRow: { paddingHorizontal: 24, paddingTop: 12, alignItems: 'flex-start' },
  screenContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 112,
    gap: 8,
  },
  screenContentWithBack: { paddingTop: 8 },
  screenCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 24,
    backgroundColor: BuddyColors.card,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    gap: 12,
  },
  illustration: {
    width: 160,
    height: 124,
  },
  screenTitle: {
    fontFamily: Fonts.serif,
    color: BuddyColors.titleText,
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
  },
  screenBody: {
    color: BuddyColors.body,
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
  },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
  actionButton: { alignSelf: 'stretch' },
});
