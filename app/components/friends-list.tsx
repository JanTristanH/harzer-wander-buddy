import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { AppColors, Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useImageRetry } from '@/lib/image-retry';
import { buildAuthenticatedImageSource } from '@/lib/images';

const AVATAR_COLORS = ['#DDE9DF', '#EADFCB', '#D7E2EC', '#E6D9E9'];

export type FriendsListItem = {
  id: string;
  name: string;
  subtitle?: string;
  image?: string;
  onPress?: () => void;
  actionLabel?: string;
  actionMuted?: boolean;
  actionDisabled?: boolean;
  onActionPress?: () => void;
};

export function FriendAvatar({
  image,
  index,
  name,
  size = 44,
  radius = 16,
  testID,
}: {
  image?: string;
  index: number;
  name?: string;
  size?: number;
  radius?: number;
  testID?: string;
}) {
  const styles = useStyles();
  const { accessToken } = useAuth();
  const avatarStyle = {
    borderRadius: radius,
    height: size,
    width: size,
  } as const;

  // Who may see a picture depends on the account, so another token may ask again.
  const { failed, onError, onLoad } = useImageRetry(image && `${image} ${accessToken ?? ''}`);
  if (image && !failed) {
    return (
      <Image
        onError={onError}
        onLoad={onLoad}
        cachePolicy="disk"
        contentFit="cover"
        source={buildAuthenticatedImageSource(image, accessToken, { width: size <= 64 ? 128 : 256 })}
        style={[avatarStyle, styles.avatarImage]}
        testID={testID}
      />
    );
  }

  const initials = name
    // Booklets of friends are named "Heft (Mia)"; the owner is no part of the initials.
    ?.replace(/\(.*\)$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  return (
    <View
      style={[
        avatarStyle,
        styles.avatarFallback,
        { backgroundColor: AVATAR_COLORS[index % AVATAR_COLORS.length] },
      ]}
      testID={testID}>
      {initials ? (
        <Text style={[styles.avatarFallbackLabel, { fontSize: Math.max(9, size * 0.28) }]}>
          {initials}
        </Text>
      ) : null}
    </View>
  );
}

function FriendsListRow({
  item,
  index,
}: {
  item: FriendsListItem;
  index: number;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.friendCard}>
      <Pressable
        disabled={!item.onPress}
        onPress={item.onPress}
        style={({ pressed }) => [styles.friendRowPressable, pressed && item.onPress && styles.pressed]}>
        <FriendAvatar image={item.image} index={index} name={item.name} />
        <View style={styles.friendBody}>
          <Text style={styles.friendName}>{item.name}</Text>
          {item.subtitle ? <Text style={styles.friendMeta}>{item.subtitle}</Text> : null}
        </View>
      </Pressable>
      {item.actionLabel && item.onActionPress ? (
        <Pressable
          accessibilityRole="button"
          disabled={item.actionDisabled}
          onPress={item.onActionPress}
          style={({ pressed }) => [
            styles.inlineActionButton,
            item.actionMuted && styles.inlineActionButtonMuted,
            item.actionDisabled && styles.inlineActionButtonDisabled,
            pressed && styles.pressed,
          ]}>
          <Text style={[styles.inlineActionLabel, item.actionMuted && styles.inlineActionLabelMuted]}>
            {item.actionLabel}
          </Text>
        </Pressable>
      ) : item.onPress ? (
        <Pressable accessibilityLabel={`${item.name} öffnen`} accessibilityRole="button" onPress={item.onPress} style={({ pressed }) => [styles.chevronButton, pressed && styles.pressed]}>
          <Feather color={colors.app.primary} name="chevron-right" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function FriendsList({ items }: { items: FriendsListItem[] }) {
  const styles = useStyles();
  return (
    <View style={styles.cardsColumn}>
      {items.map((item, index) => (
        <FriendsListRow key={item.id} index={index} item={item} />
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  cardsColumn: {
    gap: 16,
  },
  friendCard: {
    alignItems: 'center',
    backgroundColor: colors.app.surface,
    borderRadius: 18,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    shadowColor: AppColors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  friendRowPressable: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 12,
  },
  avatarImage: {
    overflow: 'hidden',
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackLabel: {
    // Like the pastel behind it the same in both designs.
    color: '#405044',
    fontFamily: Fonts.sans,
    fontWeight: '800',
  },
  friendBody: {
    flex: 1,
  },
  friendName: {
    color: colors.app.text,
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 20,
    marginBottom: 2,
  },
  friendMeta: {
    color: colors.app.textMuted,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
  },
  inlineActionButton: {
    minHeight: Layout.touchTarget,
    minWidth: Layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.app.primary,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  inlineActionButtonMuted: {
    backgroundColor: colors.fill('#e9e2d6'),
  },
  inlineActionButtonDisabled: {
    opacity: 0.7,
  },
  inlineActionLabel: {
    color: colors.app.background,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 16,
  },
  inlineActionLabelMuted: {
    color: colors.app.textSecondary,
  },
  chevronButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
  },
  pressed: {
    opacity: 0.88,
  },
}));
