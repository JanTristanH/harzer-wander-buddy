import Feather from '@expo/vector-icons/Feather';
import React, { type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { BuddyIllustration } from '@/components/buddy-illustration';
import { BackButton, BuddyBackground, PageButton, useBuddyBack } from '@/components/page-shell';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

export function LockedGuestRows({
  body = 'Melde dich an, um diese Details freizuschalten.',
  ctaLabel = 'Anmelden',
  onSignIn,
}: {
  body?: string;
  ctaLabel?: string;
  /** Omit where the screen already offers a sign-in action. */
  onSignIn?: () => void;
}) {
  const styles = useStyles();
  const { app } = useTheme();
  return (
    <View style={styles.lockedRowsWrap}>
      <View style={styles.lockedOverlay}>
        <View style={styles.lockIcon}>
          <Feather color={app.primary} name="lock" size={15} />
        </View>
        <Text style={styles.lockedText}>{body}</Text>
        {onSignIn ? <PageButton label={ctaLabel} onPress={onSignIn} variant="secondary" /> : null}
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
  previewAction?: { disabledReason?: string; label: string; onPress: () => void };
  /** Shows the round back button; use on pushed pages, not on tab roots. */
  showBack?: boolean;
  fallbackHref?: string;
  /** Extra content below the card, e.g. legal links. */
  footer?: ReactNode;
}) {
  const styles = useStyles();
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
                accessibilityLabel={previewAction.disabledReason ? previewAction.label + ' · ' + previewAction.disabledReason : undefined}
                disabled={!!previewAction.disabledReason}
                onPress={previewAction.onPress}
                style={styles.actionButton}
                variant="secondary"
              />
            ) : null}
          </View>
          {previewAction?.disabledReason && <Text style={styles.screenBody}>{previewAction.disabledReason}</Text>}
        </View>
        {footer}
      </ScrollView>
    </BuddyBackground>
  );
}

const useStyles = themedStyles(({ app, buddy }) => ({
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
    backgroundColor: app.subtle,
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
    backgroundColor: buddy.selected,
  },
  lockedText: {
    color: buddy.lockedText,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    fontWeight: '600',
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
    backgroundColor: buddy.card,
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
    color: buddy.titleText,
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
  },
  screenBody: {
    color: buddy.body,
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
  },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
  actionButton: { alignSelf: 'stretch' },
}));
