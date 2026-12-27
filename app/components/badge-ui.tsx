import { KeyboardScrollView } from '@/components/keyboard-viewport';
import React from 'react';
import {
  ActivityIndicator,
  Text,
  View,
} from 'react-native';
import { BackButton, BuddyBackground, useBuddyBack } from '@/components/page-shell';
import { MotionButton } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import type { BadgeEntry } from '@/lib/badge-types';

export const useBadgeStyles = themedStyles((colors) => ({
  page: { flex: 1 },
  content: {
    paddingHorizontal: 28,
    paddingTop: 20,
    gap: 16,
    maxWidth: 650,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: 40,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 12,
    maxWidth: 650,
    width: '100%',
    alignSelf: 'center',
  },
  eyebrow: {
    color: colors.buddy.eyebrow,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontFamily: Fonts.serif,
    color: colors.buddy.titleText,
  },
  heading: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.buddy.titleText,
  },
  text: { fontSize: 15, lineHeight: 23, color: colors.buddy.body },
  card: { padding: 20, borderRadius: 24, backgroundColor: colors.buddy.card, gap: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  button: {
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: colors.buddy.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: colors.buddy.onPrimary,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 18,
    textAlign: 'center',
  },
  secondary: { backgroundColor: colors.buddy.secondary },
  secondaryText: { color: colors.buddy.onSecondary, fontWeight: '600' },
  chip: {
    borderRadius: 18,
    backgroundColor: colors.buddy.tile,
    borderWidth: 2,
    borderColor: colors.buddy.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
  },
  selected: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  status: {
    alignSelf: 'center',
    borderRadius: 20,
    backgroundColor: colors.buddy.selected,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  mutedStatus: { backgroundColor: colors.fill('#ebeee5') },
  notice: { backgroundColor: colors.buddy.secondary, padding: 14, borderRadius: 16, color: colors.buddy.onSecondary },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.buddy.border,
    paddingVertical: 10,
  },
  center: { alignItems: 'center', gap: 14 },
  footer: {
    paddingHorizontal: 28,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: colors.fill('#f3efe6'),
  },
  footerInner: { maxWidth: 594, width: '100%', alignSelf: 'center', gap: 10 },
}));
export function BadgeButton({
  children,
  onPress,
  secondary = false,
  disabled = false,
}: {
  children: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const badgeStyles = useBadgeStyles();
  return (
    <MotionButton
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={[
        badgeStyles.button,
        secondary && badgeStyles.secondary,
        { opacity: disabled ? 0.48 : 1 },
      ]}
    >
      <Text
        style={[badgeStyles.buttonText, secondary && badgeStyles.secondaryText]}
      >
        {children}
      </Text>
    </MotionButton>
  );
}
export function BadgePage({
  title,
  eyebrow = 'Profil',
  children,
  footer,
}: React.PropsWithChildren<{ title: string; eyebrow?: string; footer?: React.ReactNode }>) {
  const badgeStyles = useBadgeStyles();
  const goBack = useBuddyBack('/(tabs)/profile');
  const { isOffline } = useAuth();
  return (
    <BuddyBackground>
      <View style={badgeStyles.topBar}>
        <BackButton onPress={goBack} />
        <Text style={badgeStyles.eyebrow}>{eyebrow}</Text>
      </View>
      <KeyboardScrollView
        style={{ flex: 1 }}
        contentContainerStyle={badgeStyles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" style={badgeStyles.title}>{title}</Text>
        {isOffline ? (
          <Text style={[badgeStyles.text, badgeStyles.notice]}>
            Offline · Gespeicherter Stand. Änderungen sind wieder online
            möglich.
          </Text>
        ) : null}
        {children}
      </KeyboardScrollView>
      {footer ? (
        <View style={badgeStyles.footer}>
          <View style={badgeStyles.footerInner}>{footer}</View>
        </View>
      ) : null}
    </BuddyBackground>
  );
}
export function BadgeLoadState({
  error,
  retry,
  loadingText = 'Deine Abzeichen werden geladen …',
}: {
  error?: unknown;
  retry: () => void;
  loadingText?: string;
}) {
  const badgeStyles = useBadgeStyles();
  const colors = useTheme();
  const { isOffline } = useAuth();
  return (
    <View style={badgeStyles.card}>
      {isOffline ? (
        <Text style={badgeStyles.text}>
          Für dieses Album ist noch kein Offline-Stand gespeichert. Öffne es
          einmal online.
        </Text>
      ) : error ? (
        <>
          <Text style={badgeStyles.text}>
            Das Abzeichenalbum konnte nicht geladen werden.
          </Text>
          <BadgeButton onPress={retry}>Erneut versuchen</BadgeButton>
        </>
      ) : (
        <>
          <ActivityIndicator color={colors.buddy.icon} />
          <Text style={badgeStyles.text}>{loadingText}</Text>
        </>
      )}
    </View>
  );
}
export function BadgeProgress({
  entry,
  compact = false,
}: {
  entry: BadgeEntry;
  compact?: boolean;
}) {
  const badgeStyles = useBadgeStyles();
  const colors = useTheme();
  return (
    <View style={{ gap: 10 }}>
      {entry.progress.map((progress) => (
        <View
          key={progress.label}
          accessible
          accessibilityLabel={`${progress.label}: ${progress.current} von ${progress.total}`}
          style={{ gap: 5 }}
        >
          <Text
            style={[
              badgeStyles.text,
              compact && { fontSize: 13, lineHeight: 18, textAlign: 'center' },
            ]}
          >
            {compact
              ? `${progress.current} / ${progress.total} ${progress.label === 'Gesamtstempel' ? 'Stempel' : progress.label === 'Bergbau-Pflichtstellen' ? 'Bergbau' : 'Pflichtstellen'}`
              : `${progress.label} · ${progress.current} / ${progress.total}`}
          </Text>
          <View
            style={{
              height: 7,
              backgroundColor: colors.fill('#dce1d4'),
              borderRadius: 5,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                height: 7,
                width: `${Math.min(100, (progress.current / progress.total) * 100)}%`,
                backgroundColor: colors.buddy.accent,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
