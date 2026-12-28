import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { SectionCard } from '@/components/section-card';
import { SkeletonBlock } from '@/components/skeleton';
import { themedStyles, useTheme } from '@/hooks/use-theme';

function MapMarkerDistanceIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg accessibilityElementsHidden height={size} importantForAccessibility="no-hide-descendants" viewBox="0 0 24 24" width={size}>
      <Path
        fill={color}
        d="M7 2C9.2 2 11 3.8 11 6C11 7.6 10.1 9 8.7 9.6L7 13L5.3 9.6C3.9 9 3 7.6 3 6C3 3.8 4.8 2 7 2M7 4C5.9 4 5 4.9 5 6C5 7.1 5.9 8 7 8C8.1 8 9 7.1 9 6C9 4.9 8.1 4 7 4M17 11C19.2 11 21 12.8 21 15C21 16.6 20.1 18 18.7 18.6L17 22L15.3 18.6C13.9 18 13 16.6 13 15C13 12.8 14.8 11 17 11M17 13C15.9 13 15 13.9 15 15C15 16.1 15.9 17 17 17C18.1 17 19 16.1 19 15C19 13.9 18.1 13 17 13M10.4 16.4L13.6 19.6L12.2 21L9 17.8L7.6 19.2L6.2 17.8L9 15L10.4 16.4Z"
      />
    </Svg>
  );
}

export type CurrentPositionDistanceSectionStatus =
  | 'no-coordinates'
  | 'idle'
  | 'denied'
  | 'loading'
  | 'error'
  | 'ready';

type CurrentPositionDistanceSectionProps = React.PropsWithChildren<{
  title: string;
  status: CurrentPositionDistanceSectionStatus;
  noCoordinatesText: string;
  promptText?: string;
  errorText?: string;
  actionLabel?: string;
  retryLabel?: string;
  errorActionLabel?: string;
  onRequestDistance?: () => void;
  loadingLineWidths?: (number | `${number}%`)[];
}>;

export function CurrentPositionDistanceSection({
  title,
  status,
  noCoordinatesText,
  promptText,
  errorText,
  actionLabel = 'Distanz berechnen',
  retryLabel = 'Erneut versuchen',
  errorActionLabel,
  onRequestDistance,
  loadingLineWidths = ['72%', '56%'],
  children,
}: CurrentPositionDistanceSectionProps) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <SectionCard title={title}>
      {status === 'no-coordinates' ? (
        <Text style={styles.emptySectionText}>{noCoordinatesText}</Text>
      ) : status === 'idle' || status === 'denied' || (status === 'error' && errorActionLabel) ? (
        <View style={styles.routePrompt}>
          <Text style={styles.emptySectionText}>{status === 'error' ? errorText : promptText}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={onRequestDistance}
            style={({ pressed }) => [styles.routeActionButton, pressed && styles.sectionActionPressed]}>
            <MapMarkerDistanceIcon color={colors.ink('#000000')} size={16} />
            <Text style={styles.routeActionButtonLabel}>
              {status === 'idle' ? actionLabel : status === 'denied' ? retryLabel : errorActionLabel}
            </Text>
          </Pressable>
        </View>
      ) : status === 'loading' ? (
        <>
          {loadingLineWidths.map((width, index) => (
            <SkeletonBlock key={`${width}-${index}`} height={14} radius={999} width={width} />
          ))}
        </>
      ) : status === 'error' ? (
        <Text style={styles.emptySectionText}>{errorText}</Text>
      ) : (
        children
      )}
    </SectionCard>
  );
}

const useStyles = themedStyles((colors) => ({
  emptySectionText: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  routePrompt: {
    gap: 10,
  },
  routeActionButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.app.actionSurface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  routeActionButtonLabel: {
    color: colors.app.textSecondary,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  sectionActionPressed: {
    opacity: 0.85,
  },
}));
