import Feather from '@expo/vector-icons/Feather';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';

import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { DetailTabs } from '@/components/detail-tabs';
import { PageButton, PageShell } from '@/components/page-shell';
import { bookletPercent } from '@/components/stamp-booklet-card';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { HttpStatusError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFriendBookletStampsQuery, useStampBookletsQuery, useStampsOverviewQuery, useUserProfileOverviewQuery } from '@/lib/queries';

const TABS = [{ key: 'all', label: 'Alle' }, { key: 'collected', label: 'Vorhanden' }, { key: 'missing', label: 'Fehlt' }] as const;
type Filter = (typeof TABS)[number]['key'];

/** A friend's booklet, read-only: which stamps it contains and which are missing. */
export default function FriendBookletScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { id, userId } = useLocalSearchParams<{ id?: string; userId?: string }>();
  const { isAuthenticated, isOffline } = useAuth();
  const booklets = useStampBookletsQuery(userId, Boolean(userId));
  const booklet = booklets.data?.find((item) => item.ID === id);
  const collected = useFriendBookletStampsQuery(userId, booklet?.ID);
  const overview = useStampsOverviewQuery();
  const { data: owner } = useUserProfileOverviewQuery(userId);
  const [filter, setFilter] = useState<Filter>('all');
  const stamps = overview.data?.stamps;

  const rows = useMemo(() => {
    if (!stamps || !collected.data) return undefined;
    const inBooklet = new Set(collected.data);
    const open = new Set(stamps.map((stamp) => stamp.ID));
    return [
      ...stamps.map(({ ID, number, name }) => ({ ID, number, name, isCollected: inBooklet.has(ID) })),
      // Stamps from closed locations follow at the end.
      ...collected.data.filter((ID) => !open.has(ID)).map((ID) => ({ ID, number: '', name: 'Stempelstelle', isCollected: true })),
    ];
  }, [collected.data, stamps]);

  const fallbackHref = userId ? `/profile/${encodeURIComponent(userId)}` : '/(tabs)/friends';
  if (!isAuthenticated) {
    return <SignInRequiredScreen fallbackHref={fallbackHref} showBack title="Hefte deiner Freunde"
      body="Melde dich an, um die Stempelhefte deiner Freunde zu sehen." onSignIn={() => router.push('/login' as never)} />;
  }

  const eyebrow = owner?.name ? `Heft von ${owner.name}` : 'Heft';
  const failed = (what: string, queries: { error: unknown; refetch: () => unknown }[]) => (
    <View style={styles.failed}>
      <Text accessibilityRole="alert" style={styles.text}>
        {what} {isOffline ? 'Du bist offline.' : 'Prüfe deine Verbindung.'}
      </Text>
      {isOffline ? null : (
        <PageButton label="Erneut versuchen" onPress={() => { queries.forEach((query) => { if (query.error) void query.refetch(); }); }} />
      )}
    </View>
  );

  // The cached list may still name a booklet that was deleted or hidden in the meantime.
  const hidden = collected.error instanceof HttpStatusError && collected.error.status === 404;
  if (!booklet || hidden) {
    const loading = Boolean(userId) && !booklets.data && !booklets.error && !isOffline;
    const unavailable = Boolean(userId) && !booklets.data && !loading;
    return (
      <PageShell eyebrow={eyebrow} fallbackHref={fallbackHref} title={loading || unavailable ? 'Heft' : 'Heft nicht gefunden'}>
        {loading ? <ActivityIndicator accessibilityLabel="Heft wird geladen" color={colors.buddy.icon} />
          : unavailable ? failed('Das Heft konnte nicht geladen werden.', [booklets])
            : <Text style={styles.text}>Dieses Heft gibt es nicht mehr oder es ist für dich nicht sichtbar.</Text>}
      </PageShell>
    );
  }

  const stampsUnavailable = !rows && Boolean(isOffline || collected.error || overview.error);
  return (
    <PageShell eyebrow={eyebrow} fallbackHref={fallbackHref} scroll={false} title={booklet.name}>
      <FlatList
        ListEmptyComponent={rows
          ? <Text style={styles.text}>{filter === 'collected' ? 'In diesem Heft ist noch kein Stempel.' : 'In diesem Heft fehlt kein Stempel.'}</Text>
          : stampsUnavailable ? failed('Die Stempel konnten nicht geladen werden.', [collected, overview])
            : <ActivityIndicator accessibilityLabel="Stempel werden geladen" color={colors.buddy.icon} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.progress}>
              {booklet.visitedCount} von {booklet.totalCount} Stempeln • {bookletPercent(booklet)} %
            </Text>
            <DetailTabs active={filter} onSelect={setFilter} tabs={TABS} />
          </View>
        }
        contentContainerStyle={styles.listContent}
        data={rows?.filter((row) => filter === 'all' || row.isCollected === (filter === 'collected'))}
        keyExtractor={(row) => row.ID}
        renderItem={({ item: { ID, number, name, isCollected } }) => {
          const state = isCollected ? 'Vorhanden' : 'Fehlt';
          return (
            <Pressable accessibilityLabel={[number, name, state].filter(Boolean).join(', ')} accessibilityRole="button"
              onPress={() => router.push(`/stamps/${ID}` as never)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Text style={[styles.number, !isCollected && styles.numberMissing]}>{number || '–'}</Text>
              <Text style={styles.name}>{name}</Text>
              {isCollected ? <Feather color={colors.buddy.icon} name="check" size={16} /> : null}
              <Text style={[styles.state, isCollected && styles.stateCollected]}>{state}</Text>
            </Pressable>
          );
        }}
        style={styles.fill}
      />
    </PageShell>
  );
}

const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  header: { gap: 14, paddingBottom: 14 },
  progress: { color: colors.buddy.body, fontSize: 15, lineHeight: 22 },
  text: { paddingVertical: 12, color: colors.buddy.body, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  failed: { gap: 8 },
  listContent: { paddingHorizontal: 28, paddingTop: 8, paddingBottom: 16 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.buddy.border },
  number: {
    minWidth: 40, paddingHorizontal: 6, paddingVertical: 8, overflow: 'hidden', borderRadius: 12, textAlign: 'center',
    backgroundColor: colors.buddy.selected, color: colors.buddy.icon, fontSize: 13, fontWeight: '700',
  },
  numberMissing: { backgroundColor: colors.buddy.input, color: colors.buddy.hint },
  name: { flex: 1, color: colors.buddy.titleText, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  state: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  stateCollected: { color: colors.buddy.icon, fontWeight: '700' },
  pressed: { opacity: 0.88 },
}));
