import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Platform, Pressable, Text, View, type ViewStyle } from 'react-native';

import { StampImage } from '@/components/stamp-image';
import { IconSwap } from '@/components/ui/feedback';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { ProfileVisitEntry } from '@/lib/api';
import { buildAuthenticatedImageSource } from '@/lib/images';

// Safari owns long presses unless text selection and its native callout are disabled.
const webRowStyle = Platform.OS === 'web'
  ? { userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as ViewStyle
  : undefined;
const webRowProps = Platform.OS === 'web'
  ? { onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault() }
  : undefined;

function formatVisitDate(value?: string) {
  const date = new Date(value || Number.NaN);
  if (Number.isNaN(date.getTime())) {
    return 'Unbekanntes Datum';
  }

  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} • ${hh}:${min}`;
}

type Props = {
  visit: ProfileVisitEntry;
  imageUrl?: string;
  accessToken: string | null;
  /** Shows a checkbox instead of the arrow; a tap then selects the visit. */
  selecting: boolean;
  selected: boolean;
  /** Only stored on this device so far, so its date cannot be changed yet. */
  pendingSync: boolean;
  onOpen: (stampId: string) => void;
  onToggle: (visitId: string) => void;
  /** Starts the selection with this visit. Missing in the history of other people. */
  onLongPress?: (visitId: string) => void;
};

/** One visit of the history. Memoized: selecting must not redraw up to 250 rows. */
export const TimelineVisitRow = React.memo(function TimelineVisitRow({
  visit, imageUrl, accessToken, selecting, selected, pendingSync, onOpen, onToggle, onLongPress,
}: Props) {
  const colors = useTheme();
  const styles = useStyles();
  const disabled = selecting ? pendingSync : !visit.stampId;

  return (
    <Pressable
      {...webRowProps}
      accessibilityHint={onLongPress && !selecting && !pendingSync ? 'Gedrückt halten, um mehrere Besuche auszuwählen' : undefined}
      // Without a label, screen readers would also read the icon character.
      accessibilityLabel={`${visit.stampNumber || '--'} ${visit.stampName}, ${formatVisitDate(visit.visitedAt)}${selecting && pendingSync ? ', wird noch übertragen' : ''}`}
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityState={{ disabled, ...(selecting ? { checked: selected } : {}) }}
      aria-checked={selecting ? selected : undefined}
      delayLongPress={500}
      disabled={disabled}
      // Stays set while selecting: without a handler, letting go of the long press would count as a tap.
      onLongPress={onLongPress && !pendingSync ? () => {
        if (selecting) onToggle(visit.id);
        else onLongPress(visit.id);
      } : undefined}
      onPress={() => {
        if (selecting) onToggle(visit.id);
        else onOpen(visit.stampId);
      }}
      style={({ pressed }) => [
        styles.row, webRowStyle, selected && styles.rowSelected,
        selecting && disabled && styles.rowDisabled, pressed && !disabled && styles.pressed,
      ]}
      testID={`timeline-visit-${visit.id}`}>
      {imageUrl ? (
        <StampImage
          cachePolicy="disk"
          contentFit="cover"
          source={buildAuthenticatedImageSource(imageUrl, accessToken, { width: 128 })}
          style={styles.artwork}
        />
      ) : (
        <View style={[styles.artwork, styles.artworkFallback]} />
      )}
      <View style={styles.body}>
        <Text style={styles.title}>
          {visit.stampNumber || '--'} {'\u2022'} {visit.stampName}
        </Text>
        <Text style={styles.subtitle}>{formatVisitDate(visit.visitedAt)}</Text>
        {selecting && pendingSync ? <Text style={styles.subtitle}>Wird noch übertragen</Text> : null}
      </View>
      {selecting ? (
        <IconSwap color={colors.ink(selected ? '#2e6b4b' : '#778277')} name={selected ? 'check-square' : 'square'} size={24} />
      ) : !disabled ? (
        <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} style={styles.arrow} />
      ) : null}
    </Pressable>
  );
});

const useStyles = themedStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.fill('#f8f6f1'),
    borderRadius: 14,
    // Always there, so selecting does not move the content.
    borderWidth: 2,
    borderColor: 'transparent',
    padding: 8,
  },
  rowSelected: {
    backgroundColor: colors.buddy.selected,
    borderColor: colors.buddy.accent,
  },
  rowDisabled: {
    opacity: 0.48,
  },
  pressed: {
    opacity: 0.84,
  },
  artwork: {
    width: 42,
    height: 42,
    borderRadius: 12,
  },
  artworkFallback: {
    backgroundColor: colors.fill('#dde9df'),
  },
  // As wide as the checkbox, so names keep their line breaks when the selection starts.
  arrow: {
    width: 24,
    textAlign: 'center',
  },
  body: {
    flex: 1,
    minWidth: 1,
  },
  title: {
    color: colors.ink('#1e2a1e'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  subtitle: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
}));
