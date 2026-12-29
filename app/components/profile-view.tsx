import { KeyboardScrollView } from '@/components/keyboard-viewport';
import { Layout, Radii } from '@/constants/theme';
import { useTabEdges } from '@/hooks/use-duo-tabs';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { BackButton, BuddyBackdrop } from '@/components/page-shell';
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
  type StyleProp,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClearableSearchInput } from '@/components/clearable-search-input';
import { NewsletterConsentCard } from '@/components/newsletter-consent-card';
import { DetailTabs, type DetailTab } from '@/components/detail-tabs';
import { FriendsList } from '@/components/friends-list';
import { ProfileImageViewer } from '@/components/profile-image-viewer';
import { BadgeTitle } from '@/components/badge-title';
import { ProfileAvatar } from '@/components/badge-artwork';
import { profileHeaderAvatarLayout } from '@/lib/profile-frame-geometry';
import { BadgeProfileSection } from '@/components/badge-profile-section';
import { useBadgeAlbum } from '@/lib/badges';
import { badgeTitle } from '@/lib/badge-types';
import { AdvancedSettings } from '@/components/profile/advanced-settings';
import { AppearanceSettings } from '@/components/profile/appearance-settings';
import { InstallAppBanner } from '@/components/profile/install-app-banner';
import { TechnicalDetails } from '@/components/profile/technical-details';
import { SkeletonBlock, SkeletonCircle } from '@/components/skeleton';
import { StampBookletCard } from '@/components/stamp-booklet-card';
import { StampFilterScroll } from '@/components/stamp-catalog-filters';
import { StampImage } from '@/components/stamp-image';
import { ThemeSwitch } from '@/components/ui/theme-switch';
import { useAuth } from '@/lib/auth';
import type { HapticStrength } from '@/lib/haptics-preferences';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { useOfflineStampResolver } from '@/lib/offline-stamp-images';
import type { ProfileVisitEntry, StampBooklet, Stampbox } from '@/lib/api';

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

type ProfileTab = 'overview' | 'stamps' | 'settings';

const OWN_TABS: readonly DetailTab<ProfileTab>[] = [
  { key: 'overview', label: 'Übersicht' },
  { key: 'stamps', label: 'Stempel' },
  { key: 'settings', label: 'Einstellungen' },
];

const FRIEND_TABS: readonly DetailTab<ProfileTab>[] = [
  { key: 'overview', label: 'Übersicht' },
  { key: 'stamps', label: 'Stempelvergleich' },
];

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
  /** Set when visits are not shared; replaces every visit-based section with this one hint. */
  visitsHiddenText?: string;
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
    onOpenAll?: () => void;
  };
  /** Booklets of a friend; shown when there is more than one. */
  booklets?: StampBooklet[];
  onBookletPress?: (bookletId: string) => void;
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
    /** Second line below the label. */
    hint?: string;
    onPress: () => void;
    /** Tab that lists the action; without it the action stays below every tab. */
    tab?: ProfileTab;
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

function useProfileAvatarLayout(frame?: string) {
  const { width } = useWindowDimensions();
  return profileHeaderAvatarLayout(frame, width);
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
  const { accessToken, isOffline } = useAuth();
  const offlineUri = useOfflineStampResolver(isOffline);

  if (imageUri) {
    return (
      <StampImage
        cachePolicy="disk"
        contentFit="cover"
        source={buildAuthenticatedImageSource(offlineUri(imageUri) ?? imageUri, accessToken, { width: 128 })}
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
  const styles = useStyles();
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
  const colors = useTheme();
  const styles = useStyles();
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
      {!disabled ? <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} /> : null}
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
  const styles = useStyles();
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
  const styles = useStyles();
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
  const colors = useTheme();
  const styles = useStyles();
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
      <Feather color={colors.ink('#2e6b4b')} name="chevron-right" size={18} />
    </Pressable>
  );
}

function SkeletonBar({ width }: { width: number | `${number}%` }) {
  return <SkeletonBlock height={12} radius={999} width={width} />;
}

function SkeletonVisitRow() {
  const styles = useStyles();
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
  const styles = useStyles();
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
  const styles = useStyles();
  const avatar = useProfileAvatarLayout();
  const safeEdges = useTabEdges();
  return (
    <SafeAreaView edges={safeEdges} style={styles.safeArea}>
      <BuddyBackdrop />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.loadingContent} showsVerticalScrollIndicator={false}>
        {onBack && <BackButton onPress={onBack} />}
        <View style={styles.heroRow}>
          <SkeletonCircle size={avatar.width} tone="muted" />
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
  const styles = useStyles();
  const safeEdges = useTabEdges();
  return (
    <SafeAreaView edges={safeEdges} style={styles.safeArea}>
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
}: React.PropsWithChildren<{ data: ProfileViewModel; onBack?: () => void; scrollRef?: React.Ref<ScrollViewInstance> }>) {
  const colors = useTheme();
  const styles = useStyles();
  const badges = useBadgeAlbum(data.badgeUserId);
  const selectedFrame = badges.data?.entries.find(entry => entry.id === badges.data?.selection.frame)?.frame;
  const avatar = useProfileAvatarLayout(selectedFrame);
  const selectedTitle = badgeTitle(badges.data);
  const actionCard = data.actionCard;
  const [selectedTab, setSelectedTab] = useState<ProfileTab>('overview');
  const own = data.mode === 'self';
  const visitsHidden = Boolean(data.visitsHiddenText);
  const activeTab = visitsHidden ? 'overview' : selectedTab;
  const footerButtons = data.footerButtons?.filter((button) => !button.tab || button.tab === activeTab) ?? [];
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
  const safeEdges = useTabEdges();

  return (
    <SafeAreaView edges={safeEdges} style={styles.safeArea}>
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
              tintColor={colors.ink('#2e6b4b')}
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
              <BackButton onPress={data.headerAction.onPress} />
              {children}
            </View>
          ) : null}
          <View style={styles.heroRow}>
            <ProfileImageViewer uri={data.avatarImage}>
              {/* Clip the transparent canvas so it cannot cover the back button. */}
              <View style={{ width: avatar.width, height: avatar.height, overflow: 'hidden' }}>
                <View style={{ position: 'absolute', left: -avatar.left, top: -avatar.top }}>
                  <ProfileAvatar
                    frame={selectedFrame}
                    image={data.avatarImage}
                    initials={selectedFrame ? data.name.slice(0, 2).toUpperCase() : undefined}
                    color={data.avatarColor}
                    size={avatar.size}
                  />
                </View>
              </View>
            </ProfileImageViewer>
            <View style={styles.headerBody}>
              <Text style={styles.headerName}>{data.name}</Text>
              {selectedTitle ? (
                <View style={styles.headerTitle}>
                  <BadgeTitle title={selectedTitle} />
                </View>
              ) : null}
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

        {visitsHidden ? (
          <View style={styles.section}>
            <Text style={styles.visitsHiddenText}>{data.visitsHiddenText}</Text>
          </View>
        ) : <View style={styles.statsCard}>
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
        </View>}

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
                  {actionCard.groupLabel && actionCard.onGroupToggle ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: actionCard.groupSelected }}
                      disabled={actionCard.groupDisabled}
                      onPress={actionCard.onGroupToggle}
                      style={({ pressed }) => [
                        styles.groupButton,
                        !actionCard.groupSelected && styles.groupButtonPrimary,
                        actionCard.groupDisabled && styles.actionPrimaryButtonDisabled,
                        pressed && styles.pressed,
                      ]}>
                      <Feather
                        color={actionCard.groupSelected ? colors.ink('#2e6b4b') : colors.ink('#f5f3ee')}
                        name={actionCard.groupSelected ? 'user-minus' : 'user-plus'}
                        size={18}
                      />
                      <Text
                        style={[
                          styles.groupButtonLabel,
                          !actionCard.groupSelected && styles.groupButtonLabelPrimary,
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
                    <ThemeSwitch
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

        {visitsHidden ? null : (
          <DetailTabs active={activeTab} onSelect={setSelectedTab} tabs={own ? OWN_TABS : FRIEND_TABS} />
        )}

        {activeTab === 'overview' && <>
        <BadgeProfileSection album={badges.data} error={badges.error} own={data.mode === 'self'} userId={data.badgeUserId} />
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

        {visitsHidden ? null : <ProfileSection title="Letzte Besuche">
          {data.timeline && data.latestVisits.length > 0 ? (
            <Text style={styles.emptyText}>
              Diese Woche: {data.timeline.thisWeek.length} {'\u2022'} Dieser Monat: {data.timeline.thisMonth.length}
            </Text>
          ) : null}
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
          {data.timeline?.onOpenAll && data.latestVisits.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={data.timeline.onOpenAll}
              style={({ pressed }) => [styles.expandListButton, pressed && styles.pressed]}>
              <Text style={styles.expandListLabel}>Alle Besuche</Text>
            </Pressable>
          ) : null}
        </ProfileSection>}

        {!visitsHidden && data.booklets && data.booklets.length > 1 ? (
          <ProfileSection title="Hefte">
            {data.booklets.map((booklet) => (
              <StampBookletCard key={booklet.ID} booklet={booklet}
                onPress={data.onBookletPress && (() => data.onBookletPress?.(booklet.ID))} />
            ))}
          </ProfileSection>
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

        {activeTab === 'stamps' && <ProfileSection title={data.stampsTitle || 'Stempelstellen'}>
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
            <StampFilterScroll bleed={SECTION_INSET} surface={colors.app.surface}>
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
                    {active ? <Feather accessible={false} name="check" size={14} color={colors.buddy.accent} /> : null}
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
                <Feather color={colors.ink('#6b7a6b')} name="search" size={14} />
              </View>
              <ClearableSearchInput
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setStampSearchQuery}
                placeholder="Stempelstelle suchen"
                placeholderTextColor={colors.ink('#6b7a6b')}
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

        {activeTab === 'settings' ? <NewsletterConsentCard /> : null}

        {activeTab === 'settings' ? <ProfileSection title="Design"><AppearanceSettings /></ProfileSection> : null}

        {activeTab === 'settings' && hapticSettings ? (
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

        {activeTab === 'settings' && Platform.OS === 'web' ? <AdvancedSettings /> : null}

        {activeTab === 'settings' ? <TechnicalDetails /> : null}

        {footerButtons.length ? (
          <View style={styles.footerButtonStack}>
            <View style={styles.footerList}>
              {footerButtons.filter((button) => button.tone !== 'danger').map((button, index) => (
                <Pressable
                  key={button.key}
                  accessibilityRole="button"
                  accessibilityLabel={[button.label, button.hint, button.badge].filter(Boolean).join(', ')}
                  onPress={button.onPress}
                  style={({ pressed }) => [styles.footerRow, index > 0 && styles.footerRowDivider, pressed && styles.pressed]}>
                  <View style={styles.footerIcon}>
                    <Feather color={colors.ink('#315b43')} name={button.icon ?? 'chevron-right'} size={18} />
                  </View>
                  <View style={styles.footerText}>
                    <Text style={styles.footerLabel}>{button.label}</Text>
                    {button.hint ? <Text style={styles.footerHint}>{button.hint}</Text> : null}
                  </View>
                  {button.badge ? <Text style={styles.noticeBadge}>{button.badge}</Text> : null}
                  <Feather color={colors.ink('#8a968a')} name="chevron-right" size={20} />
                </Pressable>
              ))}
            </View>
            {footerButtons.filter((button) => button.tone === 'danger').map((button) => (
              <Pressable
                key={button.key}
                accessibilityRole="button"
                accessibilityLabel={button.label}
                onPress={button.onPress}
                style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed]}>
                <Feather color={colors.ink('#8a2d1f')} name={button.icon ?? 'log-out'} size={18} />
                <Text style={styles.dangerLabel}>{button.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </KeyboardScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.fill('#f5f3ee'),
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
    backgroundColor: colors.fill('#f5f3ee'),
  },
  errorHeader: { paddingHorizontal: 24, paddingTop: 16 },
  helperText: {
    color: colors.ink('#5f6e5f'),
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
    backgroundColor: colors.fill('#ffffff'),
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
    color: colors.ink('#1e2a1e'),
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorBody: {
    color: colors.ink('#6b7a6b'),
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
    gap: 16,
  },
  headerBody: {
    flex: 1,
    minWidth: 1,
    gap: 8,
  },
  headerName: {
    color: colors.ink('#1e2a1e'),
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
  },
  headerTitle: {
    flexDirection: 'row',
  },
  headerMeta: {
    color: colors.app.textMuted,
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
    borderColor: colors.line('#2e6b4b'),
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  editButtonLabel: {
    textAlign: 'center',
    color: colors.ink('#2e6b4b'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statsCard: {
    backgroundColor: colors.fill('#ffffff'),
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
    color: colors.ink('#6b7a6b'),
    fontSize: 12,
    lineHeight: 16,
  },
  statValue: {
    color: colors.ink('#1e2a1e'),
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  actionCard: {
    backgroundColor: colors.fill('#ffffff'),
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
    color: colors.ink('#1e2a1e'),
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
  groupButton: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line('#2e6b4b'),
    backgroundColor: colors.fill('#f5f3ee'),
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  groupButtonPrimary: {
    backgroundColor: colors.fill('#2e6b4b'),
  },
  groupButtonLabel: {
    color: colors.ink('#2e6b4b'),
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
    fontWeight: '600',
  },
  groupButtonLabelPrimary: {
    color: colors.ink('#f5f3ee'),
  },
  toggleTile: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: colors.fill('#e9e2d6'),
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
    color: colors.ink('#2e3a2e'),
    fontSize: 13,
    lineHeight: 16,
  },
  toggleHint: {
    color: colors.ink('#6b7a6b'),
    fontSize: 11,
    lineHeight: 14,
  },
  removeButton: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: colors.fill('#c1a093'),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  removeButtonLabel: {
    color: colors.ink('#2e3a2e'),
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
    fontWeight: '600',
  },
  actionPrimaryButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: colors.fill('#2e6b4b'),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  actionPrimaryButtonMuted: {
    backgroundColor: colors.fill('#e9e2d6'),
  },
  actionPrimaryButtonDisabled: {
    opacity: 0.7,
  },
  actionPrimaryLabel: {
    color: colors.ink('#f5f3ee'),
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
  },
  actionPrimaryLabelMuted: {
    color: colors.ink('#2e3a2e'),
  },
  section: {
    backgroundColor: colors.app.surface,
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
    color: colors.ink('#1e2a1e'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  refreshHint: {
    color: colors.ink('#4d6d56'),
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
    backgroundColor: colors.fill('#ece6db'),
  },
  skeletonChipShort: {
    height: 34,
    width: 88,
    borderRadius: 999,
    backgroundColor: colors.fill('#ece6db'),
  },
  achievementRow: {
    flexDirection: 'row',
    gap: 10,
  },
  achievementCard: {
    flex: 1,
    backgroundColor: colors.fill('#f8f6f1'),
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  achievementLabel: {
    color: colors.ink('#6b7a6b'),
    fontSize: 12,
    lineHeight: 16,
  },
  achievementValue: {
    color: colors.ink('#1e2a1e'),
    fontSize: 15,
    lineHeight: 18,
    fontWeight: '600',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.fill('#f8f6f1'),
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
    color: colors.ink('#1e2a1e'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
  rowSubtitle: {
    color: colors.ink('#6b7a6b'),
    fontSize: 12,
    lineHeight: 16,
  },
  stampSearchInputShell: {
    alignItems: 'center',
    backgroundColor: colors.fill('#f6f2ea'),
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
    color: colors.ink('#1e2a1e'),
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    padding: 0,
  },
  countChip: {
    backgroundColor: colors.app.subtle,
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
    backgroundColor: colors.buddy.selected,
    borderColor: colors.buddy.accent,
  },
  countChipSuccess: {
    backgroundColor: colors.fill('#e2eee6'),
  },
  countChipSand: {
    backgroundColor: colors.fill('#f0e9dd'),
  },
  countChipRose: {
    backgroundColor: colors.fill('#caa99b'),
  },
  countChipBrown: {
    backgroundColor: colors.fill('#c1a093'),
  },
  countChipSubtle: {
    backgroundColor: colors.fill('#f6f1e8'),
  },
  countChipLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  countChipLabelActive: {
    color: colors.buddy.titleText,
    fontWeight: '700',
  },
  countChipLabelSuccess: {
    color: colors.ink('#2e6b4b'),
  },
  countChipLabelSand: {
    color: colors.ink('#7a6a4a'),
  },
  countChipLabelRose: {
    color: colors.ink('#5e3a33'),
  },
  countChipLabelBrown: {
    color: colors.ink('#1e2a1e'),
  },
  hapticChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  hapticChip: {
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.line('#d7cfbb'),
    backgroundColor: colors.fill('#f2ebde'),
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  hapticChipActive: {
    backgroundColor: colors.fill('#e6eee4'),
    borderColor: colors.line('#2e6b4b'),
  },
  hapticChipLabel: {
    color: colors.ink('#3d4a3d'),
    fontSize: 13,
    fontWeight: '700',
  },
  hapticChipLabelActive: {
    color: colors.ink('#20291f'),
  },
  countChipLabelSubtle: {
    color: colors.ink('#7a6a4a'),
  },
  stampCompareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.fill('#f8f6f1'),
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
    color: colors.ink('#6b7a6b'),
    fontSize: 11,
    lineHeight: 14,
  },
  stampCompareLabelActive: {
    color: colors.ink('#2e6b4b'),
    fontWeight: '600',
  },
  emptyText: {
    color: colors.ink('#6b7a6b'),
    fontSize: 12,
    lineHeight: 16,
  },
  visitsHiddenText: {
    color: colors.buddy.body,
    fontSize: 15,
    lineHeight: 23,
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
    backgroundColor: colors.fill('#f0e9dd'),
  },
  expandListButtonTop: {
    marginTop: 0,
    marginBottom: 6,
  },
  expandListLabel: {
    color: colors.ink('#2e6b4b'),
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
    backgroundColor: colors.fill('#ffffffcc'),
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
    borderTopColor: colors.line('#e1e4d8'),
  },
  footerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill('#dfe7d4'),
  },
  footerText: {
    flex: 1,
  },
  footerHint: {
    color: colors.buddy.hint,
    fontSize: 12,
    lineHeight: 17,
  },
  footerLabel: {
    color: colors.ink('#21382b'),
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  dangerButton: {
    minHeight: 52,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.line('#e3c5bd'),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  dangerLabel: {
    color: colors.ink('#8a2d1f'),
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.84,
  },
}));
