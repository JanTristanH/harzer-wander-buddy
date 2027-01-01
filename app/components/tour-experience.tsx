import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { FriendAvatar } from '@/components/friends-list';
import { RouteSourceNote } from '@/components/route-source-note';
import { TourCreatorName } from '@/components/tour-creator-name';
import { PlannerButton, TourRouteMap } from '@/components/tour-planner-ui';
import { TourSheet } from '@/components/tour-sheet';
import { TourStopRow } from '@/components/tour-stop-row';
import { Fonts } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';
import type { HikingRouteResult, PointOfInterest } from '@/lib/api';
import { useStampsOverviewQuery } from '@/lib/queries';
import {
  formatRouteOrder,
  formatTourDistance,
  formatTourDuration,
  formatTourTrip,
  routeName,
  routeStopAccessibilityLabel,
  routeStopEntries,
  routeStopLegLabel,
  routeStopStatus,
  routeStopTitle,
} from '@/lib/tour-automation';
import { formatTourElevation } from '@/lib/tour-elevation';
import type { TourCreator } from '@/lib/tour-creator';

type Props = {
  route: HikingRouteResult;
  points: PointOfInterest[];
  title?: string;
  creator?: TourCreator;
  index?: number;
  total?: number;
  onSelect?: (index: number) => void;
  primaryLabel: string;
  onPrimary: () => void;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  notification?: string;
  onParameters?: () => void;
  parametersDisabled?: boolean;
  parametersLabel?: string;
  description?: string;
  /** Rendered below the description. */
  note?: React.ReactNode;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

export function TourExperience({
  route, points, title, creator, index = 0, total = 1, onSelect, primaryLabel, onPrimary,
  busy, disabled, error, notification, onParameters, parametersDisabled, parametersLabel = 'Parameter ändern',
  secondaryLabel, onSecondary, description, note,
}: Props) {
  const styles = useStyles();
  const router = useRouter();
  const stops = routeStopEntries(route, points);
  const { data: stampsOverview } = useStampsOverviewQuery();
  const stampsById = useMemo(
    () => new Map(stampsOverview?.stamps.map((stamp) => [stamp.ID, stamp])),
    [stampsOverview],
  );
  const group = (route.groupSize ?? 1) > 1;
  const trip = formatTourTrip(route);
  const web = Platform.OS === 'web';

  return (
    <TourSheet
      contentKey={route.id}
      hideContentWhenCompact={!!onSelect}
      label={!web ? undefined : title
        ? 'Gespeicherte Tour'
        : `${route.matchingStampCount} ${group ? 'passende' : route.matchingStampCount === 1 ? 'neuer' : 'neue'} Stempel`}
      map={({ sheetHeight, showRoute }) => (
        <TourRouteMap
          key={route.id}
          route={route}
          points={points}
          stampsById={stampsById}
          fullHeight
          showOrderBadges={!web}
          sheetHeight={sheetHeight}
          onShowRoute={showRoute}
        />
      )}
      summary={(compact) => (
        <>
          <Text accessibilityRole="header" numberOfLines={compact ? 1 : 2} style={[styles.title, compact && styles.titleCompact]}>
            {title || routeName(route, points)}
          </Text>
          {creator && (
            <View style={styles.creator}>
              <FriendAvatar image={creator.picture} name={creator.name} index={0} size={28} radius={14} testID="tour-creator-avatar" />
              <TourCreatorName creator={creator} style={styles.creatorName} />
            </View>
          )}
          <Text style={styles.metrics}>
            {formatTourDuration(route.duration)} · {formatTourDistance(route.distance)}
          </Text>
          {onSelect && (
            <View style={styles.pager}>
              <PagerButton label="Vorheriger Vorschlag" symbol="‹" disabled={index === 0} onPress={() => onSelect(index - 1)} />
              <Text accessibilityLiveRegion="polite" style={styles.position}>Vorschlag {index + 1} von {total}</Text>
              <PagerButton label="Nächster Vorschlag" symbol="›" disabled={index === total - 1} onPress={() => onSelect(index + 1)} />
            </View>
          )}
        </>
      )}
      footer={() => (
        <>
          {notification && (
            <Text accessibilityLiveRegion="polite" style={styles.notification}>{notification}</Text>
          )}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <PlannerButton title={primaryLabel} onPress={onPrimary} disabled={disabled || busy} loading={busy} />
          <View style={styles.links}>
            {onParameters && <FooterLink label={parametersDisabled ? parametersLabel + ' · Nur mit Internetverbindung' : parametersLabel} disabled={parametersDisabled} onPress={onParameters} />}
            {onSecondary && <FooterLink label={secondaryLabel} onPress={onSecondary} />}
          </View>
        </>
      )}>
      <Text style={styles.details}>
        {[formatTourElevation(route, ' · '), `${route.stampCount ?? 0} Stempel`].filter(Boolean).join(' · ')}
      </Text>
      {trip && <Text style={styles.body}>{trip}</Text>}
      <RouteSourceNote sources={[trip ? 'osm' : undefined, ...route.path.map((entry) => entry.travelTime?.source)]} />
      {description && <Text style={styles.body}>{description}</Text>}
      {note}
      <Text accessibilityRole="header" style={styles.section}>Stationen</Text>
      {stops.map((entry, position) => {
        const { point } = entry;
        const stamp = stampsById.get(point.ID);
        const status = routeStopStatus(point, stamp);
        return (
          <TourStopRow
            key={`${point.ID}-${entry.position}`}
            order={formatRouteOrder(entry.position)}
            title={routeStopTitle(point)}
            notices={stamp?.activeNotices}
            status={status}
            leg={routeStopLegLabel(entry)}
            accessibilityLabel={routeStopAccessibilityLabel(entry, position, stops.length, status)}
            onPress={() =>
              router.push(`/${point.poiType === 'parking' ? 'parking' : 'stamps'}/${encodeURIComponent(point.ID)}` as never)
            }
          />
        );
      })}
      {!stops.length && (
        <Text style={styles.body}>
          Diese Tour hat noch keine Stationen. Im Editor kannst du Start und Ziel hinzufügen.
        </Text>
      )}
      {group && (
        <Text style={[styles.body, styles.group]}>
          {route.newStampCountForUser ?? 0} neue Stempel für dich · {route.groupSize} in der Gruppe
        </Text>
      )}
    </TourSheet>
  );
}

function PagerButton({ label, symbol, disabled, onPress }: {
  label: string; symbol: string; disabled: boolean; onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.arrow, disabled && styles.disabled]}>
      <Text style={styles.chevron}>{symbol}</Text>
    </Pressable>
  );
}

function FooterLink({ label, onPress, disabled = false }: { label?: string; disabled?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} accessibilityState={{ disabled }} style={[styles.link, disabled && { opacity: 0.5 }]}>
      <Text style={styles.linkLabel}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  title: { fontFamily: Fonts.serif, fontSize: 24, lineHeight: 30, color: colors.buddy.titleText },
  titleCompact: { fontSize: 19, lineHeight: 24 },
  creator: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  creatorName: { flexShrink: 1, color: colors.buddy.body },
  metrics: { fontSize: 16, color: colors.buddy.body, marginVertical: 8 },
  pager: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: colors.buddy.border, borderRadius: 14, marginBottom: 8,
  },
  arrow: {
    width: 56, height: 48, borderRadius: 13, backgroundColor: colors.buddy.secondary,
    alignItems: 'center', justifyContent: 'center',
  },
  disabled: { opacity: 0.35 },
  chevron: { fontSize: 32, lineHeight: 36, color: colors.buddy.onSecondary },
  position: {
    flexShrink: 1, textAlign: 'center', fontSize: 16, fontWeight: '600',
    fontVariant: ['tabular-nums'], color: colors.buddy.titleText,
  },
  details: { color: colors.buddy.hint, marginVertical: 12 },
  body: { color: colors.buddy.hint, lineHeight: 20 },
  section: { fontSize: 17, fontWeight: '700', color: colors.buddy.titleText, marginVertical: 12 },
  group: { marginTop: 12 },
  notification: { color: colors.buddy.link, fontSize: 12 },
  error: { color: colors.buddy.error },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly', columnGap: 16 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkLabel: { color: colors.buddy.link, fontWeight: '600', textAlign: 'center' },
}));
