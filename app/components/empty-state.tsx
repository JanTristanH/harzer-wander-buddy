import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { BuddyIllustration, type BuddyPose } from '@/components/buddy-illustration';
import { Fonts, Layout, Radii, Spacing } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

export function EmptyState({
  title,
  body,
  image,
  ctaLabel,
  ctaIconName,
  onCtaPress,
  variant = 'default',
  style,
}: {
  title: string;
  body: string;
  image?: BuddyPose;
  variant?: 'default' | 'discovery';
  style?: StyleProp<ViewStyle>;
  ctaLabel?: string;
  ctaIconName?: ComponentProps<typeof Feather>['name'];
  onCtaPress?: () => void;
}) {
  const styles = useStyles();
  const { ink } = useTheme();
  return (
    <View style={[styles.emptyCard, variant === 'discovery' && styles.discoveryCard, style]}>
      {image ? (
        <BuddyIllustration
          pose={image}
          style={[styles.emptyIllustration, variant === 'discovery' && styles.discoveryIllustration]}
        />
      ) : null}
      <Text style={[styles.emptyTitle, variant === 'discovery' ? styles.discoveryTitle : styles.defaultFont]}>
        {title}
      </Text>
      <Text style={[styles.emptyBody, variant === 'discovery' ? styles.discoveryBody : styles.defaultFont]}>
        {body}
      </Text>
      {ctaLabel && onCtaPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          onPress={onCtaPress}
          style={({ pressed }) => [styles.emptyCtaButton, pressed && styles.pressed]}>
          <Feather color={ink('#f5f3ee')} name={ctaIconName ?? 'search'} size={16} />
          <Text style={styles.emptyCtaLabel}>{ctaLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(({ app, ink }) => ({
  emptyCard: {
    backgroundColor: app.surface,
    borderRadius: Radii.card,
    paddingHorizontal: 18,
    paddingVertical: 18,
    shadowColor: app.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 2,
  },
  emptyTitle: {
    color: app.text,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 20,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptyBody: {
    color: app.textMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyIllustration: {
    alignSelf: 'center',
    height: 120,
    marginBottom: 12,
    width: 120,
  },
  emptyCtaButton: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: app.primary,
    borderRadius: 18,
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'center',
    marginTop: 14,
    minHeight: Layout.touchTarget,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  emptyCtaLabel: {
    fontFamily: Fonts.sans,
    color: ink('#f5f3ee'),
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  discoveryCard: {
    backgroundColor: app.discoverySurface,
    borderRadius: Radii.discovery,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
    shadowOpacity: 0,
    elevation: 0,
  },
  discoveryTitle: {
    color: app.textSecondary,
    fontFamily: Fonts.serif,
    fontWeight: '400',
    fontSize: 20,
    lineHeight: 26,
    textAlign: 'center',
    marginBottom: 0,
  },
  discoveryBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  discoveryIllustration: { marginBottom: 0 },
  pressed: { opacity: 0.85 },
  defaultFont: { fontFamily: Fonts.sans },
}));
