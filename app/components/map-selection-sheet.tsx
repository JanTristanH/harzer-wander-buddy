import { ResizeTransition } from '@/components/ui/motion';
import { themedStyles } from '@/hooks/use-theme';
import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Animated, Pressable, Text, View } from 'react-native';

import { GroupStampStatus, type GroupStampStatusProps } from '@/components/group-stamp-status';
import { StampImage } from '@/components/stamp-image';
import { StampPressStage } from '@/components/stamp-press-stage';
import { useAuth } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { webCenteredBar } from '@/lib/tab-bar-layout';

type MarkerKind = 'visited-stamp' | 'open-stamp' | 'parking';
type MapSelectionSheetMode = 'expanded' | 'compact';

export function MapSelectionSheet({
  bottomOffset,
  column,
  mode,
  item,
  metadata,
  groupStatus,
  primaryActionLabel,
  onPrimaryActionPress,
  primaryActionDisabled,
  enablePrimaryStampAnimation,
  groupActionLabel,
  onGroupActionPress,
  groupActionDisabled,
  onDetailsPress,
  onToggleExpand,
  onHeightChange,
}: {
  bottomOffset: number;
  /** Position and width when the sheet does not span the screen. */
  column?: { left?: number; maxWidth: number };
  mode: MapSelectionSheetMode;
  item: {
    kind: MarkerKind;
    title: string;
    description?: string;
    activeNotices?: string;
    imageUrl?: string;
  };
  metadata?: string;
  groupStatus?: GroupStampStatusProps;
  primaryActionLabel?: string;
  onPrimaryActionPress?: () => void;
  primaryActionDisabled?: boolean;
  enablePrimaryStampAnimation?: boolean;
  groupActionLabel?: string;
  onGroupActionPress?: () => void;
  groupActionDisabled?: boolean;
  onDetailsPress?: () => void;
  onToggleExpand?: () => void;
  onHeightChange?: (height: number) => void;
}) {
  const styles = useStyles();
  const { accessToken, isAuthenticated, isOffline } = useAuth();
  const offlineUri = useOfflineStampResolver(isOffline);
  const isCompact = mode === 'compact';
  const isInteractive = Boolean(onDetailsPress);
  const imageSource = item.imageUrl
    ? buildAuthenticatedImageSource(offlineUri(item.imageUrl) ?? item.imageUrl, accessToken, { width: 128 })
    : null;
  const handleSheetPress = isCompact ? onToggleExpand : onDetailsPress;
  const showGroupAction = Boolean(groupActionLabel);
  const showPrimaryAction = Boolean(primaryActionLabel) && !showGroupAction;
  const isPrimaryStampAnimationEnabled = Boolean(
    showPrimaryAction && enablePrimaryStampAnimation && !primaryActionDisabled
  );

  return (
    <View style={[styles.bottomSheet, column, { bottom: bottomOffset }]}>
      <ResizeTransition onHeightChange={onHeightChange} style={styles.sheetContent} trigger={isCompact}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          item.title,
          // The label replaces the visible texts for screen readers, so it has to carry the distance too.
          !isCompact && metadata?.trim(),
          isCompact ? 'Auswahl erweitern' : 'Details öffnen',
        ].filter(Boolean).join('. ')}
        accessibilityState={{ disabled: !handleSheetPress, expanded: !isCompact }}
        disabled={!handleSheetPress}
        onPress={handleSheetPress}
        style={({ pressed }) => [
          styles.sheetBody,
          pressed && (isCompact || isInteractive) && styles.pressed,
        ]}>
        <View pointerEvents="none" style={[styles.detailRow, isCompact && styles.detailRowCompact]}>
          {isCompact ? null : imageSource ? (
            <StampImage cachePolicy="disk" contentFit="cover" source={imageSource} style={styles.detailArtwork} />
          ) : (
            <LinearGradient
              colors={
                item.kind === 'visited-stamp'
                  ? ['#4b875f', '#8fd2a4']
                  : item.kind === 'open-stamp'
                    ? ['#ab8d7d', '#dbc6b7']
                    : ['#2f7dd7', '#6cb1ff']
              }
              style={styles.detailArtwork}
            />
          )}
          <View style={styles.detailCopy}>
            <Text numberOfLines={column != null && !isCompact ? 3 : 1} style={styles.detailTitle}>
              {item.title}
            </Text>
            <StampNoticeBadge value={item.activeNotices} />
            {!isCompact && item.description?.trim() ? (
              <Text numberOfLines={2} style={styles.detailDescription}>
                {item.description}
              </Text>
            ) : null}
          </View>

          <View
            style={[
              styles.detailBadge,
              item.kind === 'visited-stamp'
                ? styles.detailBadgeVisited
                : item.kind === 'open-stamp'
                  ? styles.detailBadgeOpen
                  : styles.detailBadgeParking,
            ]}>
            <Text
              style={[
                styles.detailBadgeText,
                item.kind === 'visited-stamp'
                  ? styles.detailBadgeTextVisited
                  : item.kind === 'open-stamp'
                    ? styles.detailBadgeTextOpen
                    : styles.detailBadgeTextParking,
              ]}>
              {item.kind === 'visited-stamp'
                ? 'Besucht'
                : item.kind === 'open-stamp'
                  ? isAuthenticated ? 'Unbesucht' : 'Stempelstelle'
                  : 'Parkplatz'}
            </Text>
          </View>
        </View>

        {item.kind !== 'parking' && groupStatus ? (
          <View pointerEvents="none">
            <GroupStampStatus {...groupStatus} />
          </View>
        ) : null}

        {!isCompact && metadata?.trim() ? (
          <View pointerEvents="none" style={styles.detailMetaRow}>
            <Text numberOfLines={2} style={styles.detailMeta}>
              {metadata}
            </Text>
          </View>
        ) : null}
      </Pressable>

      {!isCompact && (showPrimaryAction || showGroupAction || onDetailsPress) ? (
        // Remeasure the animated button when folding changes its label from two lines to one.
        <View key={column?.maxWidth} style={styles.actionRow}>
          {showGroupAction ? (
            <Pressable
              accessibilityRole="button"
              disabled={groupActionDisabled}
              onPress={onGroupActionPress}
              style={({ pressed }) => [
                styles.groupAction,
                groupActionDisabled && styles.groupActionDisabled,
                pressed && !groupActionDisabled && styles.pressed,
              ]}>
              <Text style={styles.groupActionLabel}>{groupActionLabel}</Text>
            </Pressable>
          ) : showPrimaryAction ? (
            <StampPressStage enabled={isPrimaryStampAnimationEnabled} style={styles.primaryActionStage}>
              {({ buttonAnimatedStyle, onPressIn, onPressOut }) => (
                <Animated.View style={[styles.primaryActionAnimated, buttonAnimatedStyle]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!primaryActionDisabled }}
                    disabled={primaryActionDisabled}
                    onPress={onPrimaryActionPress}
                    onPressIn={onPressIn}
                    onPressOut={onPressOut}
                    style={({ pressed }) => [
                      styles.primaryAction,
                      primaryActionDisabled && styles.primaryActionDisabled,
                      pressed && !primaryActionDisabled && styles.pressed,
                    ]}>
                    <Text style={styles.primaryActionLabel}>{primaryActionLabel}</Text>
                  </Pressable>
                </Animated.View>
              )}
            </StampPressStage>
          ) : null}
          {onDetailsPress ? (
            <Pressable
              accessibilityRole="button"
              onPress={onDetailsPress}
              style={({ pressed }) => [styles.detailAction, pressed && styles.pressed]}>
              <Text style={styles.detailActionLabel}>Details öffnen</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      </ResizeTransition>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  bottomSheet: {
    position: 'absolute',
    left: 16,
    right: 16,
    ...webCenteredBar,
    backgroundColor: colors.app.surface,
    borderRadius: 22,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 6,
  },
  sheetContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  sheetBody: {
    gap: 10,
  },
  bottomSheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.fill('#d8ded6'),
    alignSelf: 'center',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailRowCompact: {
    gap: 10,
  },
  detailArtwork: {
    width: 56,
    height: 56,
    borderRadius: 14,
  },
  detailCopy: {
    flex: 1,
    minWidth: 1,
  },
  detailTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  detailDescription: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  detailBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  detailBadgeVisited: {
    backgroundColor: colors.fill('#deebe2'),
  },
  detailBadgeOpen: {
    backgroundColor: colors.fill('#f0e7e0'),
  },
  detailBadgeParking: {
    backgroundColor: colors.fill('#e3effc'),
  },
  detailBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  detailBadgeTextVisited: {
    color: colors.app.primary,
  },
  detailBadgeTextOpen: {
    color: colors.ink('#7d5f52'),
  },
  detailBadgeTextParking: {
    color: colors.ink('#2666b0'),
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  primaryActionStage: {
    flex: 1,
    position: 'relative',
    overflow: 'visible',
  },
  primaryActionAnimated: {
    flex: 1,
  },
  primaryAction: {
    flex: 1,
    backgroundColor: colors.app.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionDisabled: {
    backgroundColor: colors.fill('#b8c7bb'),
  },
  primaryActionLabel: {
    color: colors.app.background,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  groupAction: {
    flex: 1,
    minWidth: 110,
    backgroundColor: colors.fill('#e9e2d6'),
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupActionDisabled: {
    opacity: 0.55,
  },
  groupActionLabel: {
    color: colors.ink('#59483f'),
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  detailAction: {
    flex: 1,
    backgroundColor: colors.fill('#eef3ed'),
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailActionLabel: {
    color: colors.app.primary,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
  },
}));
