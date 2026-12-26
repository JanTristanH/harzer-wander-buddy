import { KeyboardScrollView } from '@/components/keyboard-viewport';
import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BackButton, BuddyBackground, useBuddyBack } from '@/components/page-shell';
import { MotionButton } from '@/components/ui/motion';
import { BuddyColors, Fonts } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import type { BadgeEntry } from '@/lib/badge-types';

export const badgeStyles = StyleSheet.create({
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
    color: BuddyColors.eyebrow,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontFamily: Fonts.serif,
    color: BuddyColors.titleText,
  },
  heading: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: BuddyColors.titleText,
  },
  text: { fontSize: 15, lineHeight: 23, color: BuddyColors.body },
  card: { padding: 20, borderRadius: 24, backgroundColor: BuddyColors.card, gap: 16 },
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
    backgroundColor: BuddyColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: BuddyColors.onPrimary,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 18,
    textAlign: 'center',
  },
  secondary: { backgroundColor: BuddyColors.secondary },
  secondaryText: { color: BuddyColors.onSecondary, fontWeight: '600' },
  chip: {
    borderRadius: 18,
    backgroundColor: BuddyColors.tile,
    borderWidth: 2,
    borderColor: BuddyColors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
  },
  selected: { backgroundColor: BuddyColors.selected, borderColor: BuddyColors.accent },
  status: {
    alignSelf: 'center',
    borderRadius: 20,
    backgroundColor: BuddyColors.selected,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  mutedStatus: { backgroundColor: '#EBEEE5' },
  notice: { backgroundColor: BuddyColors.secondary, padding: 14, borderRadius: 16, color: BuddyColors.onSecondary },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: BuddyColors.border,
    paddingVertical: 10,
  },
  center: { alignItems: 'center', gap: 14 },
  footer: {
    paddingHorizontal: 28,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: '#F3EFE6',
  },
  footerInner: { maxWidth: 594, width: '100%', alignSelf: 'center', gap: 10 },
});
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
          <ActivityIndicator color={BuddyColors.icon} />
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
              backgroundColor: '#DCE1D4',
              borderRadius: 5,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                height: 7,
                width: `${Math.min(100, (progress.current / progress.total) * 100)}%`,
                backgroundColor: BuddyColors.accent,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
