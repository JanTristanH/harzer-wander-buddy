import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppColors, Design } from '@/constants/theme';

const lockedIllustration = require('@/assets/images/buddy/telescope.png');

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
}: {
  title: string;
  body: string;
  ctaLabel?: string;
  onSignIn: () => void;
  previewAction?: { label: string; onPress: () => void };
}) {
  return (
    <SafeAreaView style={styles.screenSafeArea}>
      <View style={styles.screenContent}>
        <View style={styles.screenCard}>
          <Image accessibilityLabel="" accessible={false} contentFit="contain" source={lockedIllustration} style={styles.illustration} />
          <Text style={styles.screenTitle}>{title}</Text>
          <Text style={styles.screenBody}>{body}</Text>
          {previewAction ? (
            <Pressable
              accessibilityRole="button"
              onPress={previewAction.onPress}
              style={({ pressed }) => [styles.screenButton, pressed && styles.signInButtonPressed]}>
              <Feather color={AppColors.background} name="compass" size={16} />
              <Text style={styles.screenButtonLabel}>{previewAction.label}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
          accessibilityLabel={ctaLabel}
            onPress={onSignIn}
            style={({ pressed }) => [styles.screenButton, previewAction && styles.secondaryButton, pressed && styles.signInButtonPressed]}>
            <Feather color={previewAction ? AppColors.primary : AppColors.background} name="log-in" size={16} />
            <Text style={[styles.screenButtonLabel, previewAction && styles.secondaryButtonLabel]}>{ctaLabel}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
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
    backgroundColor: '#eef7f0',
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
  screenSafeArea: {
    flex: 1,
    backgroundColor: AppColors.background,
  },
  screenContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 112,
  },
  screenCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 22,
    backgroundColor: AppColors.surface,
    paddingHorizontal: 22,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 12,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 4,
  },
  illustration: {
    width: 150,
    height: 118,
  },
  screenTitle: {
    color: AppColors.text,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  screenBody: {
    color: '#5b675a',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  screenButton: {
    minHeight: Design.touch,
    borderRadius: 999,
    backgroundColor: AppColors.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryButton: { backgroundColor: '#E8EFDF' },
  secondaryButtonLabel: { color: AppColors.primary },
  screenButtonLabel: {
    color: AppColors.background,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
});
