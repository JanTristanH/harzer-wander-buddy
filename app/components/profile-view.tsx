import { KeyboardScrollView } from '@/components/keyboard-viewport';
import { AppColors, BuddyColors, Layout, Radii } from '@/constants/theme';
import { BackButton, BuddyBackdrop, PageButton } from '@/components/page-shell';
import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import {
  type ImageStyle,
  useWindowDimensions,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  type StyleProp,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClearableSearchInput } from '@/components/clearable-search-input';
import { FriendsList } from '@/components/friends-list';
import { ProfileImageViewer } from '@/components/profile-image-viewer';
import { BadgeTitle } from '@/components/badge-title';
import { ProfileAvatar } from '@/components/badge-artwork';
import { isProfileFrameId, profileAvatarLayout, profileFrameLayout } from '@/lib/profile-frame-geometry';
import { BadgeProfileSection } from '@/components/badge-profile-section';
import { useBadgeAlbum } from '@/lib/badges';
import { badgeTitle } from '@/lib/badge-types';
import { AdvancedSettings } from '@/components/profile/advanced-settings';
import { InstallAppBanner } from '@/components/profile/install-app-banner';
import { TechnicalDetails } from '@/components/profile/technical-details';
import { ProfileTimelineSummarySection } from '@/components/profile-timeline-summary-section';
import { SkeletonBlock, SkeletonCircle } from '@/components/skeleton';
import { StampFilterScroll } from '@/components/stamp-catalog-filters';
import { useAuth } from '@/lib/auth';
import type { HapticStrength } from '@/lib/haptics-preferences';
import { buildAuthenticatedImageSource } from '@/lib/images';
import type { ProfileVisitEntry, Stampbox } from '@/lib/api';

type HeaderAction =
  | {
      type: 'back';
      onPress: () => void;
    }
  | {
      type: 'edit';
      label: string;
      onPress: () => void;
    };

type ProfileActionCard =
  | {
      type: 'friendship';
      statusLabel: string;
      toggleLabel: string;
      value: boolean;
      busy?: boolean;
      groupLabel?: string;
      groupSelected?: boolean;
      groupDisabled?: boolean;
      onGroupToggle?: () => void;
      removeLabel: string;
      onToggle: (value: boolean) => void;
      onRemove: () => void;
    }
  | {
      type: 'button';
      label: string;
      onPress: () => void;
      disabled?: boolean;
      muted?: boolean;
      busy?: boolean;
    };

type StampChip = {
  key: string;
  label: string;
  tone?: 'success' | 'sand' | 'rose' | 'brown' | 'subtle';
};

type SimpleStampItem = {
  kind: 'simple';
  stamp: Stampbox;
};

type CompareStampItem = {
  kind: 'compare';
  stamp: Stampbox;
  meVisited: boolean;
  otherVisited: boolean;
};

export type ProfileViewModel = {
  badgeUserId?: string;
  mode: 'self' | 'user';
  name: string;
  subtitle: string;
  headerAction?: HeaderAction;
  avatarColor?: string;
  avatarImage?: string;
  installAppBanner?: {
    visible: boolean;
  };
  stats: {
    label: string;
    value: string;
  }[];
  actionCard?: ProfileActionCard;
  primaryComparisonEntry?: boolean;
  achievements?: {
    id: string;
    label: string;
    value: string;
  }[];
  latestVisits: ProfileVisitEntry[];
  latestVisitsEmptyText: string;
  onVisitPress?: (stampId: string) => void;
  timeline?: {
    thisWeek: ProfileVisitEntry[];
    thisMonth: ProfileVisitEntry[];
    weekEmptyText?: string;
    monthEmptyText?: string;
    onOpenAll?: () => void;
  };
  friendSummary?: {
    name: string;
    subtitle: string;
    image?: string;
    onPress: () => void;
  };
  friendsList?: {
    items: {
      id: string;
      name: string;
      image?: string;
      subtitle?: string;
      onPress: () => void;
    }[];
    emptyText: string;
  };
  stampsTitle?: string;
  stampChips: StampChip[];
  activeStampChip: string;
  onSelectStampChip: (key: string) => void;
  stampItems: (SimpleStampItem | CompareStampItem)[];
  onStampPress: (stampId: string) => void;
  emptyStampText: string;
  emptyStampIllustration?: React.ComponentProps<typeof Image>['source'];
  footerButtons?: {
    badge?: string;
    icon?: React.ComponentProps<typeof Feather>['name'];
    /** `danger` renders a separate, outlined action below the list (e.g. logout). */
    tone?: 'default' | 'danger';
    key: string;
    label: string;
    onPress: () => void;
  }[];
  hapticSettings?: {
    value: HapticStrength;
    options: {
      key: HapticStrength;
      label: string;
    }[];
    onChange: (value: HapticStrength) => void;
  };
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshHint?: string;
  showDeferredSkeletons?: boolean;
};

const DEFAULT_VISIBLE_ITEMS = 5;
// Inner horizontal padding of profile sections; the stamp chip row bleeds into it up to the card edge.
const SECTION_INSET = 12;
const MIN_ITEMS_FOR_TOP_COLLAPSE_TOGGLE = 15;

function formatVisitDate(value?: string) {
  if (!value) {
    return 'Unbekanntes Datum';
  }

  const date = new Date(value);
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

function getTrimmedText(value: unknown, fallback: string) {
  if (typeof value !== 'string') {
    return fallback;
  }

  const trimmedValue = value.trim();
  return trimmedValue || fallback;
}

function artworkGradient(index: number, visited: boolean) {
  if (visited) {
    return index % 2 === 0
      ? (['#458962', '#8fd2a4'] as const)
      : (['#4a8464', '#c2dfae'] as const);
  }

  return index % 2 === 0
    ? (['#b6beac', '#e1d2bd'] as const)
    : (['#a6b39c', '#d7cfbb'] as const);
}

const PROFILE_TITLE_HEIGHT = 32;
function useProfileAvatarLayout(frame?: string) {
  const { width } = useWindowDimensions();
  const size = Math.min(174, Math.round(width * 0.44));
  const { centerX, centerY, photoDiameter, outlineRadius } = profileAvatarLayout(size);
  const artwork = isProfileFrameId(frame) ? profileFrameLayout(frame, size) : undefined;
  const radius = frame ? outlineRadius : photoDiameter / 2;

  // Keep the full photo and illustration, but give unused canvas space back
  // to the name and the stats. Tall crowns and wide frames expand as needed.
  const halfWidth = Math.max(size * 0.54, artwork ? Math.max(centerX - artwork.left, artwork.left + artwork.width - centerX) : radius);
  const top = Math.min(size * 0.18, artwork?.top ?? centerY - radius);
  const bottom = artwork ? artwork.top + artwork.height : centerY + radius;
  return {
    size,
    photoDiameter,
    photoTop: centerY - top - photoDiameter / 2,
    container: { width: halfWidth * 2, minHeight: size + PROFILE_TITLE_HEIGHT },
    artwork: { height: bottom - top, alignItems: 'center' as const },
    offset: { marginTop: -top },
  };
}

function stampArtworkUri(stamp?: Stampbox) {
  return stamp?.heroImageUrl?.trim() || stamp?.image?.trim() || '';
}

function StampArtwork({
  index,
  visited,
  imageUri,
  style,
}: {
  index: number;
  visited: boolean;
  imageUri?: string;
  style: StyleProp<ImageStyle>;
}) {
  const { accessToken } = useAuth();

  if (imageUri) {
    return (
      <Image
        cachePolicy="disk"
        contentFit="cover"
        source={buildAuthenticatedImageSource(imageUri, accessToken, { width: 128 })}
        style={style}
      />
    );
  }

  return <LinearGradient colors={artworkGradient(index, visited)} style={style} />;
}

function normalizedText(value: unknown) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim().toLocaleLowerCase();
}

function stampSearchText(stamp: Stampbox) {
  return [stamp.number, stamp.name, stamp.description]
    .map((value) => normalizedText(value))
    .filter(Boolean)
    .join(' ');
}

function ProfileSection({
  title,
  children,
}: React.PropsWithChildren<{
  title: string;
}>) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function VisitRow({
  visit,
  index,
  onPress,
}: {
  visit: ProfileViewModel['latestVisits'][number];
  index: number;
  onPress?: (stampId: string) => void;
}) {
  const disabled = !visit.stampId || !onPress;

  return (
    <Pressable
      disabled={disabled}
      onPress={() => visit.stampId && onPress?.(visit.stampId)}
      style={({ pressed }) => [styles.rowCard, pressed && !disabled && styles.pressed]}>
      <StampArtwork imageUri={visit.heroImageUrl} index={index} style={styles.rowArtwork} visited />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>
          {visit.stampNumber || '--'} {'\u2022'} {visit.stampName}
        </Text>
        <Text style={styles.rowSubtitle}>{formatVisitDate(visit.visitedAt)}</Text>
      </View>
      {!disabled ? <Feather color="#2e6b4b" name="chevron-right" size={18} /> : null}
    </Pressable>
  );
}

function StampComparisonRow({
  item,
  index,
  profileName,
  onPress,
}: {
  item: CompareStampItem;
  index: number;
  profileName: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.stampCompareRow, pressed && styles.pressed]}>
      <StampArtwork
        imageUri={stampArtworkUri(item.stamp)}
        index={index}
        style={styles.stampCompareArtwork}
        visited={item.meVisited || item.otherVisited}
      />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>
          {item.stamp.number || '--'} {'\u2022'} {item.stamp.name}
        </Text>
        <Text numberOfLines={2} style={styles.rowSubtitle}>
          {getTrimmedText(item.stamp.description, 'Keine Beschreibung verfügbar.')}
        </Text>
      </View>
      <View style={styles.stampCompareStatus}>
        <StampComparisonStatus name="Du" visited={item.meVisited} />
        <StampComparisonStatus name={profileName} visited={item.otherVisited} />
      </View>
    </Pressable>
  );
}

function StampComparisonStatus({ name, visited }: { name: string; visited: boolean }) {
  const textStyle = [styles.stampCompareLabel, visited && styles.stampCompareLabelActive];

  return (
    <View
      accessible
      accessibilityLabel={`${name}: ${visited ? 'besucht' : 'nicht besucht'}`}
      style={styles.stampCompareStatusLine}>
      <Text numberOfLines={1} style={[textStyle, styles.stampCompareName]}>{name}</Text>
      <Text style={textStyle}>{visited ? '✓' : '·'}</Text>
    </View>
  );
}

function SimpleStampRow({
  item,
  index,
  onPress,
}: {
  item: SimpleStampItem;
  index: number;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.stampCompareRow, pressed && styles.pressed]}>
      <StampArtwork
        imageUri={stampArtworkUri(item.stamp)}
        index={index}
        style={styles.stampCompareArtwork}
        visited={!!item.stamp.hasVisited}
      />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>
          {item.stamp.number || '--'} {'\u2022'} {item.stamp.name}
        </Text>
        <Text numberOfLines={2} style={styles.rowSubtitle}>
          {getTrimmedText(item.stamp.description, 'Keine Beschreibung verfügbar.')}
        </Text>
      </View>
      <Feather color="#2e6b4b" name="chevron-right" size={18} />
    </Pressable>
  );
}

function SkeletonBar({ width }: { width: number | `${number}%` }) {
  return <SkeletonBlock height={12} radius={999} width={width} />;
}

function SkeletonVisitRow() {
  return (
    <View style={styles.skeletonRow}>
      <SkeletonBlock height={54} radius={18} width={54} />
      <View style={styles.skeletonBody}>
        <SkeletonBar width="58%" />
        <SkeletonBar width="42%" />
      </View>
    </View>
  );
}

function SkeletonFriendRow() {
  return (
    <View style={styles.skeletonFriendRow}>
      <SkeletonCircle size={52} tone="muted" />
      <View style={styles.skeletonBody}>
        <SkeletonBar width="46%" />
        <SkeletonBar width="34%" />
      </View>
    </View>
  );
}

export function ProfileLoadingState({ label, onBack }: { label: string; onBack?: () => void }) {
  const avatar = useProfileAvatarLayout();
  return (
    <SafeAreaView style={styles.safeArea}>
      <BuddyBackdrop />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.loadingContent} showsVerticalScrollIndicator={false}>
        {onBack && <BackButton onPress={onBack} />}
        <View style={styles.heroRow}>
          <View style={{
            ...avatar.container,
            paddingTop: avatar.photoTop,
            alignItems: 'center',
          }}>
            <SkeletonCircle size={avatar.photoDiameter} tone="muted" />
          </View>
          <View style={styles.loadingHeaderCopy}>
            <SkeletonBlock height={20} radius={10} tone="strong" width="64%" />
            <SkeletonBlock height={14} radius={7} width="72%" />
            <SkeletonBlock height={14} radius={7} width="54%" />
          </View>
        </View>

        <View style={styles.loadingStatsRow}>
          <View style={styles.loadingStatCard}>
            <SkeletonBlock height={16} radius={8} tone="strong" width="48%" />
            <SkeletonBlock height={12} radius={6} width="70%" />
          </View>
          <View style={styles.loadingStatCard}>
            <SkeletonBlock height={16} radius={8} tone="strong" width="52%" />
            <SkeletonBlock height={12} radius={6} width="62%" />
          </View>
          <View style={styles.loadingStatCard}>
            <SkeletonBlock height={16} radius={8} tone="strong" width="56%" />
            <SkeletonBlock height={12} radius={6} width="66%" />
          </View>
        </View>

        <View style={styles.section}>
          <SkeletonBlock height={18} radius={9} tone="strong" width="42%" />
          <SkeletonVisitRow />
          <SkeletonVisitRow />
        </View>

        <View style={styles.section}>
          <SkeletonBlock height={18} radius={9} tone="strong" width="38%" />
          <SkeletonFriendRow />
          <SkeletonFriendRow />
          <SkeletonFriendRow />
        </View>

        <View style={styles.section}>
          <SkeletonBlock height={18} radius={9} tone="strong" width="44%" />
          <View style={styles.skeletonChipRow}>
            <SkeletonBlock height={34} radius={999} width={120} />
            <SkeletonBlock height={34} radius={999} width={116} />
            <SkeletonBlock height={34} radius={999} width={84} />
          </View>
          <SkeletonVisitRow />
          <SkeletonVisitRow />
        </View>

        <Text style={styles.helperText}>{label}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

export function ProfileErrorState({
  title,
  body,
  onBack,
}: {
  title: string;
  body: string;
  onBack?: () => void;
}) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <BuddyBackdrop />
      {onBack && <View style={styles.errorHeader}><BackButton onPress={onBack} /></View>}
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>{title}</Text>
        <Text style={styles.errorBody}>{body}</Text>
      </View>
    </SafeAreaView>
  );
}

export function ProfileView({
  data,
  children,
  onBack,
  scrollRef,
}: React.PropsWithChildren<{ data: ProfileViewModel; onBack?: () => void; scrollRef?: React.Ref<ScrollView> }>) {
  const badges = useBadgeAlbum(data.badgeUserId);
  const selectedFrame = badges.data?.entries.find(entry => entry.id === badges.data?.selection.frame)?.frame;
  const avatar = useProfileAvatarLayout(selectedFrame);
  const selectedTitle = badgeTitle(badges.data);
  const actionCard = data.actionCard;
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const own = data.mode === 'self';
  const showComparisonEntry = !own && data.primaryComparisonEntry && !comparisonOpen;
  const [showAllVisits, setShowAllVisits] = useState(false);
  const [showAllFriends, setShowAllFriends] = useState(false);
  const [showAllStamps, setShowAllStamps] = useState(false);
  const [stampSearchQuery, setStampSearchQuery] = useState('');
  const normalizedStampSearchQuery = normalizedText(stampSearchQuery);

  useEffect(() => {
    setShowAllVisits(false);
    setShowAllFriends(false);
    setShowAllStamps(false);
    setStampSearchQuery('');
  }, [
    data.mode,
    data.name,
    data.latestVisits.length,
    data.friendsList?.items.length,
    data.activeStampChip,
    data.stampItems.length,
  ]);

  useEffect(() => {
    setShowAllStamps(false);
  }, [normalizedStampSearchQuery]);

  const visibleVisits = useMemo(
    () => (showAllVisits ? data.latestVisits : data.latestVisits.slice(0, DEFAULT_VISIBLE_ITEMS)),
    [data.latestVisits, showAllVisits]
  );

  const visibleFriends = useMemo(() => {
    if (!data.friendsList) {
      return [];
    }

    return showAllFriends ? data.friendsList.items : data.friendsList.items.slice(0, DEFAULT_VISIBLE_ITEMS);
  }, [data.friendsList, showAllFriends]);

  const filteredStamps = useMemo(() => {
    if (!normalizedStampSearchQuery) {
      return data.stampItems;
    }

    return data.stampItems.filter((item) =>
      stampSearchText(item.stamp).includes(normalizedStampSearchQuery)
    );
  }, [data.stampItems, normalizedStampSearchQuery]);

  const visibleStamps = useMemo(
    () => (showAllStamps ? filteredStamps : filteredStamps.slice(0, DEFAULT_VISIBLE_ITEMS)),
    [filteredStamps, showAllStamps]
  );

  const hiddenVisitCount = Math.max(0, data.latestVisits.length - DEFAULT_VISIBLE_ITEMS);

  const hiddenFriendCount = data.friendsList
    ? Math.max(0, data.friendsList.items.length - DEFAULT_VISIBLE_ITEMS)
    : 0;

  const hiddenStampCount = Math.max(0, filteredStamps.length - DEFAULT_VISIBLE_ITEMS);
  const hasStampSearchQuery = normalizedStampSearchQuery.length > 0;
  const hapticSettings = data.hapticSettings;

  return (
    <SafeAreaView style={styles.safeArea}>
      <BuddyBackdrop />
      <KeyboardScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        contentInset={{ bottom: 160 }}
        refreshControl={
          data.onRefresh ? (
            <RefreshControl
              onRefresh={data.onRefresh}
              refreshing={!!data.refreshing}
              tintColor="#2e6b4b"
            />
          ) : undefined
        }
        scrollIndicatorInsets={{ bottom: 160 }}
        showsVerticalScrollIndicator={false}
        style={styles.scrollView}>
        <InstallAppBanner visible={data.installAppBanner?.visible} />

        <View style={styles.headerRow}>
          {onBack && <View style={styles.headerActions}><BackButton onPress={onBack} /></View>}
          {data.headerAction?.type === 'back' ? (
            <View style={styles.headerActions}>
              <Pressable
                accessibilityLabel="Zurück"
                accessibilityRole="button"
                onPress={data.headerAction.onPress}
                style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
                <Feather color="#1e2a1e" name="arrow-left" size={16} />
              </Pressable>
              {children}
            </View>
          ) : null}
          <View style={styles.heroRow}>
            <ProfileImageViewer uri={data.avatarImage}>
              <View style={avatar.container}>
                <View style={avatar.artwork}>
                  <View style={avatar.offset}>
                    <ProfileAvatar
                      frame={selectedFrame}
                      image={data.avatarImage}
                      initials={selectedFrame ? data.name.slice(0, 2).toUpperCase() : undefined}
                      color={data.avatarColor}
                      size={avatar.size}
                    />
                  </View>
                </View>
                {selectedTitle ? (
                  <View style={styles.profileBadge}>
                    <BadgeTitle title={selectedTitle} />
                  </View>
                ) : null}
              </View>
            </ProfileImageViewer>
            <View style={styles.headerBody}>
              <Text style={styles.headerName}>{data.name}</Text>
              {data.subtitle ? <Text style={styles.headerMeta}>{data.subtitle}</Text> : null}
              {data.headerAction?.type === 'edit' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={data.headerAction.label}
                  onPress={data.headerAction.onPress}
                  style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}>
                  <Text style={styles.editButtonLabel}>{data.headerAction.label}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        {data.refreshHint ? <Text style={styles.refreshHint}>{data.refreshHint}</Text> : null}

        <View style={styles.statsCard}>
          {data.showDeferredSkeletons
            ? Array.from({ length: 3 }).map((_, index) => (
                <View key={`stat-skeleton-${index}`} style={styles.statBlock}>
                  <SkeletonBar width="54%" />
                  <View style={styles.statSkeletonGap} />
                  <SkeletonBar width="38%" />
                </View>
              ))
            : data.stats.map((stat) => (
                <View key={stat.label} style={styles.statBlock}>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                  <Text style={styles.statValue}>{stat.value}</Text>
                </View>
              ))}
        </View>

        {data.showDeferredSkeletons ? (
          <View style={styles.actionCard}>
            <SkeletonBar width="34%" />
            <View style={styles.actionCardSkeletonGap} />
            <SkeletonBar width="72%" />
            <SkeletonBar width="48%" />
          </View>
        ) : actionCard ? (
          <View style={styles.actionCard}>
            <Text style={styles.actionCardTitle}>Freundschaft</Text>
            {actionCard.type === 'friendship' ? (
              <>
                <View style={styles.actionCardStack}>
                  <View style={styles.statusTile}>
                    <Text style={styles.statusTileLabel}>{actionCard.statusLabel}</Text>
                  </View>
                  {actionCard.groupLabel && actionCard.onGroupToggle ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: actionCard.groupSelected }}
                      disabled={actionCard.groupDisabled}
                      onPress={actionCard.onGroupToggle}
                      style={({ pressed }) => [
                        styles.groupButton,
                        actionCard.groupSelected && styles.groupButtonSelected,
                        actionCard.groupDisabled && styles.actionPrimaryButtonDisabled,
                        pressed && styles.pressed,
                      ]}>
                      <Feather
                        color={actionCard.groupSelected ? '#f5f3ee' : '#2e6b4b'}
                        name={actionCard.groupSelected ? 'user-minus' : 'user-plus'}
                        size={18}
                      />
                      <Text
                        style={[
                          styles.groupButtonLabel,
                          actionCard.groupSelected && styles.groupButtonLabelSelected,
                        ]}>
                        {actionCard.groupLabel}
                      </Text>
                    </Pressable>
                  ) : null}
                  <View style={styles.toggleTile}>
                    <View style={styles.toggleHeader}>
                      <Text style={styles.toggleLabel}>{actionCard.toggleLabel}</Text>
                      <Text style={styles.toggleHint}>
                        {actionCard.value ? 'Aktiv' : 'Inaktiv'}
                      </Text>
                    </View>
                    <Switch
                      disabled={actionCard.busy}
                      onValueChange={actionCard.onToggle}
                      thumbColor="#f5f3ee"
                      trackColor={{ false: '#c9c2b8', true: '#2e6b4b' }}
                      value={actionCard.value}
                    />
                  </View>
                  <Pressable
                    disabled={actionCard.busy}
                    onPress={actionCard.onRemove}
                    style={({ pressed }) => [
                      styles.removeButton,
                      actionCard.busy && styles.actionPrimaryButtonDisabled,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={styles.removeButtonLabel}>
                      {actionCard.busy ? '...' : actionCard.removeLabel}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={actionCard.disabled || actionCard.busy}
                onPress={actionCard.onPress}
                style={({ pressed }) => [
                  styles.actionPrimaryButton,
                  actionCard.muted && styles.actionPrimaryButtonMuted,
                  (actionCard.disabled || actionCard.busy) && styles.actionPrimaryButtonDisabled,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.actionPrimaryLabel,
                    actionCard.muted && styles.actionPrimaryLabelMuted,
                  ]}>
                  {actionCard.busy ? '...' : actionCard.label}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {showComparisonEntry ? (
          <PageButton label="Stempelvergleich öffnen" variant="primary" onPress={() => setComparisonOpen(true)} />
        ) : !own && (
          <View accessibilityRole="tablist" style={styles.profileTabs}>
            {['Übersicht', 'Stempelvergleich'].map((label, index) => {
              const selected = comparisonOpen === (index === 1);
              return (
                <Pressable
                  key={label}
                  accessibilityLabel={label}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  aria-selected={selected}
                  onPress={() => setComparisonOpen(index === 1)}
                  style={[styles.countChip, styles.profileTab, selected && styles.countChipSelected]}>
                  {selected ? <Feather accessible={false} name="check" size={14} color={BuddyColors.accent} /> : null}
                  <Text style={[styles.countChipLabel, selected && styles.countChipLabelActive]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {(own || !comparisonOpen) && <>
        <BadgeProfileSection album={badges.data} error={badges.error} own={data.mode === 'self'} />
        {data.achievements && data.achievements.length > 0 ? (
          <ProfileSection title="Erfolge & Meilensteine">
            <View style={styles.achievementRow}>
              {data.achievements.map((achievement) => (
                <View key={achievement.id} style={styles.achievementCard}>
                  <Text style={styles.achievementLabel}>{achievement.label}</Text>
                  <Text style={styles.achievementValue}>{achievement.value}</Text>
                </View>
              ))}
            </View>
          </ProfileSection>
        ) : null}

        <ProfileSection title="Letzte Besuche">
          {data.showDeferredSkeletons ? (
            <>
              <SkeletonVisitRow />
              <SkeletonVisitRow />
            </>
          ) : data.latestVisits.length > 0 ? (
            <>
              {showAllVisits &&
              hiddenVisitCount > 0 &&
              data.latestVisits.length >= MIN_ITEMS_FOR_TOP_COLLAPSE_TOGGLE ? (
                <Pressable
                  onPress={() => setShowAllVisits(false)}
                  style={({ pressed }) => [
                    styles.expandListButton,
                    styles.expandListButtonTop,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.expandListLabel}>Weniger anzeigen</Text>
                </Pressable>
              ) : null}
              {visibleVisits.map((visit, index) => (
                <VisitRow key={visit.id} index={index} onPress={data.onVisitPress} visit={visit} />
              ))}
              {hiddenVisitCount > 0 ? (
                <Pressable
                  onPress={() => setShowAllVisits((current) => !current)}
                  style={({ pressed }) => [styles.expandListButton, pressed && styles.pressed]}>
                  <Text style={styles.expandListLabel}>
                    {showAllVisits ? 'Weniger anzeigen' : `${hiddenVisitCount} weitere anzeigen`}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <Text style={styles.emptyText}>{data.latestVisitsEmptyText}</Text>
          )}
        </ProfileSection>

        {data.timeline ? (
          <ProfileTimelineSummarySection
            onOpenAll={data.timeline.onOpenAll}
            thisMonthCount={data.timeline.thisMonth.length}
            thisWeekCount={data.timeline.thisWeek.length}
          />
        ) : null}

        {data.friendSummary ? (
          <ProfileSection title="Freunde">
            <FriendsList
              items={[
                {
                  id: 'friend-summary',
                  image: data.friendSummary.image,
                  name: data.friendSummary.name,
                  onPress: data.friendSummary.onPress,
                  subtitle: data.friendSummary.subtitle,
                },
              ]}
            />
          </ProfileSection>
        ) : null}

        {data.friendsList ? (
          <ProfileSection title="Freunde">
            {data.showDeferredSkeletons ? (
              <>
                <SkeletonFriendRow />
                <SkeletonFriendRow />
                <SkeletonFriendRow />
              </>
            ) : data.friendsList.items.length > 0 ? (
              <>
                {showAllFriends &&
                hiddenFriendCount > 0 &&
                data.friendsList.items.length >= MIN_ITEMS_FOR_TOP_COLLAPSE_TOGGLE ? (
                  <Pressable
                    onPress={() => setShowAllFriends(false)}
                    style={({ pressed }) => [
                      styles.expandListButton,
                      styles.expandListButtonTop,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={styles.expandListLabel}>Weniger anzeigen</Text>
                  </Pressable>
                ) : null}
                <FriendsList
                  items={visibleFriends.map((friend) => ({
                    id: friend.id,
                    image: friend.image,
                    name: friend.name,
                    onPress: friend.onPress,
                    subtitle: friend.subtitle,
                  }))}
                />
                {hiddenFriendCount > 0 ? (
                  <Pressable
                    onPress={() => setShowAllFriends((current) => !current)}
                    style={({ pressed }) => [styles.expandListButton, pressed && styles.pressed]}>
                    <Text style={styles.expandListLabel}>
                      {showAllFriends ? 'Weniger anzeigen' : `${hiddenFriendCount} weitere anzeigen`}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : (
              <Text style={styles.emptyText}>{data.friendsList.emptyText}</Text>
            )}
          </ProfileSection>
        ) : null}

        </>}

        {(own || comparisonOpen) && <ProfileSection title={data.stampsTitle || 'Stempelstellen'}>
          {data.showDeferredSkeletons ? (
            <>
              <View style={styles.skeletonChipRow}>
                <View style={styles.skeletonChip} />
                <View style={styles.skeletonChip} />
                <View style={styles.skeletonChipShort} />
              </View>
              <SkeletonVisitRow />
              <SkeletonVisitRow />
              <SkeletonVisitRow />
            </>
          ) : (
            <StampFilterScroll bleed={SECTION_INSET} surface={AppColors.surface}>
              {data.stampChips.map((chip) => {
                const active = data.activeStampChip === chip.key;
                return (
                  <Pressable
                    accessibilityLabel={chip.label}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    aria-pressed={active}
                    key={chip.key}
                    onPress={() => data.onSelectStampChip(chip.key)}
                    style={({ pressed }) => [
                      styles.countChip,
                      active && styles.countChipSelected,
                      pressed && styles.pressed,
                    ]}>
                    {active ? <Feather accessible={false} name="check" size={14} color={BuddyColors.accent} /> : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.countChipLabel,
                        active && styles.countChipLabelActive,
                      ]}>
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </StampFilterScroll>
          )}

          {!data.showDeferredSkeletons ? (
            <View style={styles.stampSearchInputShell}>
              <View style={styles.stampSearchInputIconWrap}>
                <Feather color="#6b7a6b" name="search" size={14} />
              </View>
              <ClearableSearchInput
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setStampSearchQuery}
                placeholder="Stempelstelle suchen"
                placeholderTextColor="#6b7a6b"
                style={styles.stampSearchInput}
                value={stampSearchQuery}
              />
            </View>
          ) : null}

          {!data.showDeferredSkeletons && filteredStamps.length > 0 ? (
            <>
              {showAllStamps &&
              hiddenStampCount > 0 &&
              filteredStamps.length >= MIN_ITEMS_FOR_TOP_COLLAPSE_TOGGLE ? (
                <Pressable
                  onPress={() => setShowAllStamps(false)}
                  style={({ pressed }) => [
                    styles.expandListButton,
                    styles.expandListButtonTop,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.expandListLabel}>Weniger anzeigen</Text>
                </Pressable>
              ) : null}
              {visibleStamps.map((item, index) =>
                item.kind === 'compare' ? (
                  <StampComparisonRow
                    key={item.stamp.ID}
                    index={index}
                    item={item}
                    profileName={data.name}
                    onPress={() => data.onStampPress(item.stamp.ID)}
                  />
                ) : (
                  <SimpleStampRow
                    key={item.stamp.ID}
                    index={index}
                    item={item}
                    onPress={() => data.onStampPress(item.stamp.ID)}
                  />
                )
              )}
              {hiddenStampCount > 0 ? (
                <Pressable
                  onPress={() => setShowAllStamps((current) => !current)}
                  style={({ pressed }) => [styles.expandListButton, pressed && styles.pressed]}>
                  <Text style={styles.expandListLabel}>
                    {showAllStamps ? 'Weniger anzeigen' : `${hiddenStampCount} weitere anzeigen`}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : !data.showDeferredSkeletons ? (
            hasStampSearchQuery ? (
              <Text style={styles.emptyText}>
                {`Keine Stempelstellen passend zu ${stampSearchQuery.trim()} gefunden.`}
              </Text>
            ) : data.emptyStampIllustration ? (
              <View style={styles.emptyStampState}>
                <Image
                  contentFit="contain"
                  source={data.emptyStampIllustration}
                  style={styles.emptyStampIllustration}
                />
                <Text style={[styles.emptyText, styles.emptyStampText]}>{data.emptyStampText}</Text>
              </View>
            ) : (
              <Text style={styles.emptyText}>{data.emptyStampText}</Text>
            )
          ) : null}
        </ProfileSection>}

        {hapticSettings ? (
          <ProfileSection title="Vibration">
            <View style={styles.hapticChipRow}>
              {hapticSettings.options.map((option) => {
                const isActive = hapticSettings.value === option.key;
                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: isActive }}
                    aria-checked={isActive}
                    onPress={() => hapticSettings.onChange(option.key)}
                    style={({ pressed }) => [
                      styles.hapticChip,
                      isActive && styles.hapticChipActive,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.hapticChipLabel, isActive && styles.hapticChipLabelActive]}>
                      {isActive ? '✓ ' : ''}{option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ProfileSection>
        ) : null}

        {data.mode === 'self' && Platform.OS === 'web' ? <AdvancedSettings /> : null}

        {data.mode === 'self' ? <TechnicalDetails /> : null}

        {data.footerButtons?.length ? (
          <View style={styles.footerButtonStack}>
            <View style={styles.footerList}>
              {data.footerButtons.filter((button) => button.tone !== 'danger').map((button, index) => (
                <Pressable
                  key={button.key}
                  accessibilityRole="button"
                  accessibilityLabel={[button.label, button.badge].filter(Boolean).join(', ')}
                  onPress={button.onPress}
                  style={({ pressed }) => [styles.footerRow, index > 0 && styles.footerRowDivider, pressed && styles.pressed]}>
                  <View style={styles.footerIcon}>
                    <Feather color="#315B43" name={button.icon ?? 'chevron-right'} size={18} />
                  </View>
                  <Text style={styles.footerLabel}>{button.label}</Text>
                  {button.badge ? <Text style={styles.noticeBadge}>{button.badge}</Text> : null}
                  <Feather color="#8A968A" name="chevron-right" size={20} />
                </Pressable>
              ))}
            </View>
            {data.footerButtons.filter((button) => button.tone === 'danger').map((button) => (
              <Pressable
                key={button.key}
                accessibilityRole="button"
                accessibilityLabel={button.label}
                onPress={button.onPress}
                style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed]}>
                <Feather color="#8A2D1F" name={button.icon ?? 'log-out'} size={18} />
                <Text style={styles.dangerLabel}>{button.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </KeyboardScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f5f3ee',
  },
  scrollView: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: Layout.contentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 220,
    gap: 12,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
    backgroundColor: '#f5f3ee',
  },
  errorHeader: { paddingHorizontal: 24, paddingTop: 16 },
  helperText: {
    color: '#5f6e5f',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  loadingContent: {
    width: '100%',
    maxWidth: Layout.contentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 220,
    gap: 12,
  },
  loadingHeaderCopy: {
    flex: 1,
    gap: 8,
  },
  loadingStatsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  loadingStatCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  errorTitle: {
    color: '#1e2a1e',
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorBody: {
    color: '#6b7a6b',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerRow: {
    gap: 12,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -10,
    gap: 8,
  },
  backButton: {
    width: Layout.touchTarget,
    height: Layout.touchTarget,
    borderRadius: 8,
    backgroundColor: '#f0e9dd',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerBody: {
    flex: 1,
    minWidth: 1,
    gap: 8,
  },
  headerName: {
    color: '#1e2a1e',
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
  },
  headerMeta: {
    color: AppColors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  editButton: {
    minHeight: Layout.touchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#2e6b4b',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  editButtonLabel: {
    textAlign: 'center',
    color: '#2e6b4b',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  profileBadge: {
    // Let larger text grow downwards while keeping the title below the artwork.
    marginTop: 8,
    minHeight: PROFILE_TITLE_HEIGHT,
    marginHorizontal: -12,
    alignItems: 'center',
  },
  profileBadgeLabel: {
    color: '#2e3a2e',
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  statsCard: {
    backgroundColor: '#ffffff',
    borderRadius: Radii.card,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    gap: 12,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  statBlock: {
    flex: 1,
  },
  statSkeletonGap: {
    height: 10,
  },
  statLabel: {
    color: '#6b7a6b',
    fontSize: 12,
    lineHeight: 16,
  },
  statValue: {
    color: '#1e2a1e',
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  actionCard: {
    backgroundColor: '#ffffff',
    borderRadius: Radii.card,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'column',
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  actionCardSkeletonGap: {
    height: 6,
  },
  actionCardTitle: {
    color: '#1e2a1e',
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  actionCardStack: {
    gap: 8,
  },
  actionCardRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statusTile: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#2e6b4b',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  statusTileLabel: {
    color: '#f5f3ee',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
  },
  groupButton: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2e6b4b',
    backgroundColor: '#f5f3ee',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  groupButtonSelected: {
    backgroundColor: '#2e6b4b',
  },
  groupButtonLabel: {
    color: '#2e6b4b',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
    fontWeight: '600',
  },
  groupButtonLabelSelected: {
    color: '#f5f3ee',
  },
  toggleTile: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: '#e9e2d6',
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  toggleHeader: {
    flex: 1,
    gap: 4,
  },
  toggleLabel: {
    color: '#2e3a2e',
    fontSize: 13,
    lineHeight: 16,
  },
  toggleHint: {
    color: '#6b7a6b',
    fontSize: 11,
    lineHeight: 14,
  },
  removeButton: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: '#c1a093',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  removeButtonLabel: {
    color: '#2e3a2e',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
    fontWeight: '600',
  },
  actionPrimaryButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: '#2e6b4b',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  actionPrimaryButtonMuted: {
    backgroundColor: '#e9e2d6',
  },
  actionPrimaryButtonDisabled: {
    opacity: 0.7,
  },
  actionPrimaryLabel: {
    color: '#f5f3ee',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
  },
  actionPrimaryLabelMuted: {
    color: '#2e3a2e',
  },
  section: {
    backgroundColor: AppColors.surface,
    borderRadius: Radii.card,
    paddingHorizontal: SECTION_INSET,
    paddingVertical: 12,
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  sectionTitle: {
    color: '#1e2a1e',
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  refreshHint: {
    color: '#4d6d56',
    fontSize: 13,
    lineHeight: 18,
    marginTop: -6,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  skeletonFriendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  skeletonBody: {
    flex: 1,
    gap: 8,
  },
  skeletonChipRow: {
    flexDirection: 'row',
    gap: 10,
  },
  skeletonChip: {
    height: 34,
    width: 120,
    borderRadius: 999,
    backgroundColor: '#ece6db',
  },
  skeletonChipShort: {
    height: 34,
    width: 88,
    borderRadius: 999,
    backgroundColor: '#ece6db',
  },
  achievementRow: {
    flexDirection: 'row',
    gap: 10,
  },
  achievementCard: {
    flex: 1,
    backgroundColor: '#f8f6f1',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  achievementLabel: {
    color: '#6b7a6b',
    fontSize: 12,
    lineHeight: 16,
  },
  achievementValue: {
    color: '#1e2a1e',
    fontSize: 15,
    lineHeight: 18,
    fontWeight: '600',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8f6f1',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  rowArtwork: {
    width: 42,
    height: 42,
    borderRadius: 12,
  },
  rowBody: {
    flex: 1,
    minWidth: 1,
  },
  rowTitle: {
    color: '#1e2a1e',
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  rowSubtitle: {
    color: '#6b7a6b',
    fontSize: 12,
    lineHeight: 16,
  },
  stampSearchInputShell: {
    alignItems: 'center',
    backgroundColor: '#f6f2ea',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  stampSearchInputIconWrap: {
    alignItems: 'center',
    height: 14,
    justifyContent: 'center',
    width: 14,
  },
  stampSearchInput: {
    color: '#1e2a1e',
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    padding: 0,
  },
  profileTabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  profileTab: { flexGrow: 1, alignItems: 'center' },
  countChip: {
    backgroundColor: AppColors.subtle,
    borderWidth: 1,
    borderColor: 'transparent',
    minHeight: Layout.touchTarget,
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'center',
    minWidth: 92,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  countChipSelected: {
    backgroundColor: BuddyColors.selected,
    borderColor: BuddyColors.accent,
  },
  countChipSuccess: {
    backgroundColor: '#e2eee6',
  },
  countChipSand: {
    backgroundColor: '#f0e9dd',
  },
  countChipRose: {
    backgroundColor: '#caa99b',
  },
  countChipBrown: {
    backgroundColor: '#c1a093',
  },
  countChipSubtle: {
    backgroundColor: '#f6f1e8',
  },
  countChipLabel: {
    color: AppColors.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  countChipLabelActive: {
    color: BuddyColors.titleText,
    fontWeight: '700',
  },
  countChipLabelSuccess: {
    color: '#2e6b4b',
  },
  countChipLabelSand: {
    color: '#7a6a4a',
  },
  countChipLabelRose: {
    color: '#5e3a33',
  },
  countChipLabelBrown: {
    color: '#1e2a1e',
  },
  hapticChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hapticChip: {
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#d7cfbb',
    backgroundColor: '#f2ebde',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  hapticChipActive: {
    backgroundColor: '#e6eee4',
    borderColor: '#2e6b4b',
  },
  hapticChipLabel: {
    color: '#3d4a3d',
    fontSize: 13,
    fontWeight: '700',
  },
  hapticChipLabelActive: {
    color: '#20291f',
  },
  countChipLabelSubtle: {
    color: '#7a6a4a',
  },
  stampCompareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8f6f1',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  stampCompareArtwork: {
    width: 48,
    height: 48,
    borderRadius: 12,
  },
  stampCompareStatus: {
    gap: 4,
    width: '34%',
  },
  stampCompareStatusLine: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 4,
  },
  stampCompareName: {
    flexShrink: 1,
    minWidth: 0,
  },
  stampCompareLabel: {
    color: '#6b7a6b',
    fontSize: 11,
    lineHeight: 14,
  },
  stampCompareLabelActive: {
    color: '#2e6b4b',
    fontWeight: '600',
  },
  emptyText: {
    color: '#6b7a6b',
    fontSize: 12,
    lineHeight: 16,
  },
  emptyStampState: {
    alignItems: 'center',
    gap: 8,
  },
  emptyStampIllustration: {
    width: 120,
    height: 120,
  },
  emptyStampText: {
    textAlign: 'center',
  },
  expandListButton: {
    alignSelf: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#f0e9dd',
  },
  expandListButtonTop: {
    marginTop: 0,
    marginBottom: 6,
  },
  expandListLabel: {
    color: '#2e6b4b',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  noticeBadge: {
    color: '#fff',
    backgroundColor: '#784319',
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    overflow: 'hidden',
  },
  footerButtonStack: {
    gap: 16,
    marginTop: 8,
  },
  footerList: {
    backgroundColor: '#FFFFFFCC',
    borderRadius: 24,
    overflow: 'hidden',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  footerRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#E1E4D8',
  },
  footerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DFE7D4',
  },
  footerLabel: {
    flex: 1,
    color: '#21382B',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  dangerButton: {
    minHeight: 52,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#E3C5BD',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  dangerLabel: {
    color: '#8A2D1F',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.84,
  },
});
