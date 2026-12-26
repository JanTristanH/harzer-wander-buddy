import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { ConfirmPulse, IconSwap } from '@/components/ui/feedback';
import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import Feather from '@expo/vector-icons/Feather';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Platform, Pressable, Text, View, type ViewStyle } from 'react-native';

import { GroupStampStatus, getGroupStampStatus } from '@/components/group-stamp-status';
import { StampImage } from '@/components/stamp-image';
import { UncollectedStampArtwork } from '@/components/uncollected-stamp-artwork';
import type { Stampbox } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';

// Safari owns long presses unless text selection and its native callout are disabled.
const webCardInteractionStyle: (ViewStyle & {
  userSelect: 'none';
  WebkitUserSelect: string; WebkitTouchCallout: string;
}) | undefined = Platform.OS === 'web' ? {
  userSelect: 'none' as const, WebkitUserSelect: 'none', WebkitTouchCallout: 'none',
} : undefined;
const webCardInteractionProps = Platform.OS === 'web' ? {
  onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
} : {};

type StampListItemProps = {
  item: Stampbox;
  index: number;
  onPress: () => void;
  onLongPress?: () => void;
  onStamp?: () => void;
  onRemoveStamp?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  disabled?: boolean;
  metaLabel?: string | null;
  // Second line below metaLabel, so both fit next to the visit state on narrow screens.
  metaCaption?: string;
  groupActive?: boolean;
  groupMembers?: readonly {
    id: string;
    name: string;
    picture?: string;
  }[];
  currentUser?: {
    name?: string;
    picture?: string;
  };
  groupSize?: number;
};

function cardGradient(index: number, visited: boolean) {
  if (visited) {
    return index % 2 === 0
      ? (['#458962', '#8fd2a4'] as const)
      : (['#4a8464', '#c2dfae'] as const);
  }

  return index % 2 === 0
    ? (['#b6beac', '#e1d2bd'] as const)
    : (['#a6b39c', '#d7cfbb'] as const);
}

function StampListItemComponent({
  item,
  index,
  onPress,
  onLongPress,
  onStamp,
  onRemoveStamp,
  selectionMode = false,
  selected = false,
  disabled = false,
  metaLabel,
  metaCaption,
  groupActive = false,
  groupMembers = [],
  currentUser,
  groupSize,
}: StampListItemProps) {
  const colors = useTheme();
  const styles = useStyles();
  const { accessToken, isAuthenticated, isOffline } = useAuth();
  const consumedLongPress = React.useRef(false);
  const showUncollectedArtwork = isAuthenticated && !item.hasVisited;
  const artworkUri = item.heroImageUrl?.trim() || item.image?.trim() || '';
  const localUri = useOfflineStampResolver(isOffline)(artworkUri);
  const artworkSource = React.useMemo(
    () => localUri ? { uri: localUri, cacheKey: localUri } : artworkUri ? buildAuthenticatedImageSource(artworkUri, accessToken, { width: 128 }) : null,
    [artworkUri, accessToken, localUri]
  );
  const { memberStatuses, resolvedGroupSize, resolvedVisitedCount } = getGroupStampStatus({
    item, groupMembers, currentUser, groupSize,
  });
  const groupAccessibilityLabel = groupActive
    ? `Stempel ${item.number || '--'}: ${item.name}. ${
        item.hasVisited ? 'Besucht' : 'Unbesucht'
      }. Gruppe: ${resolvedVisitedCount} von ${resolvedGroupSize} besucht. ${memberStatuses
        .map((member) => `${member.name} ${member.visited ? 'besucht' : 'unbesucht'}`)
        .join(', ')}`
    : undefined;
  const accessibilityLabel = groupAccessibilityLabel ?? `Stempel ${item.number || '--'}: ${item.name}. ${isAuthenticated ? item.hasVisited ? 'Besucht' : 'Unbesucht' : 'Entdecken'}`;

  return (
    <Pressable
      {...webCardInteractionProps}
      // The label replaces the visible texts for screen readers, so it has to carry the distance too.
      accessibilityLabel={metaLabel ? `${accessibilityLabel}. ${[metaLabel, metaCaption].filter(Boolean).join(' ')}` : accessibilityLabel}
      accessibilityRole={selectionMode ? 'checkbox' : 'button'}
      accessibilityState={{ disabled, ...(selectionMode ? { checked: selected } : {}) }}
      aria-checked={selectionMode ? selected : undefined}
      accessibilityHint={onLongPress ? 'Gedrückt halten, um mehrere Stempelstellen auszuwählen' : undefined}
      accessibilityActions={[
        ...(onStamp ? [{ name: 'stamp', label: 'Stempeln' }] : []),
        ...(onRemoveStamp ? [{ name: 'removeStamp', label: 'Stempel entfernen' }] : []),
      ]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'stamp') onStamp?.();
        if (nativeEvent.actionName === 'removeStamp') onRemoveStamp?.();
      }}
      testID={`stamp-list-item-${item.ID}`}
      disabled={disabled}
      onPressIn={() => { consumedLongPress.current = false; }}
      onPress={() => {
        if (consumedLongPress.current) { consumedLongPress.current = false; return; }
        onPress();
      }}
      onLongPress={onLongPress ? () => { consumedLongPress.current = true; onLongPress(); } : undefined}
      delayLongPress={500}
      style={({ pressed }) => [
        styles.card,
        webCardInteractionStyle,
        groupActive && styles.cardWithGroup,
        selectionMode && styles.cardSelectable,
        selected && styles.cardSelected,
        pressed && styles.cardPressed,
      ]}>
      <View style={styles.cardMainRow}>
        {artworkSource ? (
          showUncollectedArtwork ? (
            <UncollectedStampArtwork
              source={artworkSource}
              style={styles.cardArtwork}
            />
          ) : (
            <StampImage
              cachePolicy="disk"
              contentFit="cover"
              source={artworkSource}
              style={styles.cardArtwork}
              testID="stamp-artwork-color"
            />
          )
        ) : (
          <LinearGradient accessible={false} colors={cardGradient(index, !!item.hasVisited)} style={[styles.cardArtwork, styles.artworkFallback]}>
            <Feather color="#24543c" name="map-pin" size={24} />
            <Text selectable={false} style={styles.artworkNumber}>{item.number || 'HWN'}</Text>
          </LinearGradient>
        )}

        <View style={styles.cardBody}>
          <Text selectable={false} numberOfLines={2} style={styles.cardTitle}>
            {item.number || '--'} {'\u2022'} {item.name}
          </Text>
          <Text selectable={false} numberOfLines={1} style={styles.cardDescription}>
            {item.description?.trim() || 'Keine Beschreibung verfügbar.'}
          </Text>

          <StampNoticeBadge value={item.activeNotices} />
          <View style={styles.cardMetaRow}>
            <ConfirmPulse value={!!item.hasVisited} style={[styles.statePill, item.hasVisited ? styles.statePillVisited : styles.statePillOpen]}>
              <IconSwap
                color={item.hasVisited ? colors.app.primary : colors.app.warning}
                name={item.hasVisited ? 'check' : 'circle'}
                size={11}
              />
              <Text
                selectable={false}
                style={[
                  styles.statePillLabel,
                  item.hasVisited ? styles.statePillLabelVisited : styles.statePillLabelOpen,
                ]}>
                {isAuthenticated ? item.hasVisited ? 'Besucht' : 'Unbesucht' : 'Entdecken'}
              </Text>
            </ConfirmPulse>
            {metaLabel && metaCaption ? (
              <View style={styles.distanceStack}>
                <Text selectable={false} numberOfLines={1} style={styles.distanceLabel}>{metaLabel}</Text>
                <Text selectable={false} numberOfLines={1} style={styles.distanceCaption}>{metaCaption}</Text>
              </View>
            ) : metaLabel ? <Text selectable={false} style={styles.distanceLabel}>{metaLabel}</Text> : null}
          </View>
        </View>

        <IconSwap color={selected ? colors.ink('#2e6b4b') : colors.ink('#8b957f')} name={selectionMode ? selected ? 'check-square' : 'square' : 'chevron-right'} size={selectionMode ? 24 : 18} style={styles.cardChevron} />
      </View>

      {groupActive ? (
        <GroupStampStatus
          accessible={false}
          item={item}
          groupMembers={groupMembers}
          currentUser={currentUser}
          groupSize={groupSize}
        />
      ) : null}
    </Pressable>
  );
}

export const StampListItem = React.memo(StampListItemComponent);

const useStyles = themedStyles((colors) => ({
  cardSelectable: { borderColor: colors.line('rgba(46, 107, 75, 0.22)') },
  cardSelected: { borderColor: colors.line('#2e6b4b'), backgroundColor: colors.fill('#edf5ee') },
  card: {
    flex: 1,
    minHeight: 100,
    gap: 12,
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderWidth: 2,
    borderColor: colors.app.border,
  },
  cardWithGroup: {
    minHeight: 152,
  },
  cardMainRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardPressed: {
    opacity: 0.85,
  },
  artworkFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  artworkNumber: {
    // The gradient behind it is light in both designs.
    color: '#24543c',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  cardArtwork: {
    width: 64,
    height: 64,
    borderRadius: 8,
  },
  cardBody: {
    flex: 1,
    minWidth: 1,
  },
  cardTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  cardDescription: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 16,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
  },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statePillVisited: {
    backgroundColor: colors.fill('#e2eee6'),
  },
  statePillOpen: {
    backgroundColor: colors.fill('#f0e9dd'),
  },
  statePillLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  statePillLabelVisited: {
    color: colors.app.primary,
  },
  statePillLabelOpen: {
    color: colors.app.warning,
  },
  distanceLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  distanceStack: {
    alignItems: 'flex-end',
  },
  distanceCaption: {
    color: colors.app.textMuted,
    fontSize: 11,
    lineHeight: 13,
  },
  cardChevron: {
    flexShrink: 0,
  },
}));
