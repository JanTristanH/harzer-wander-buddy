import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { BookletNameDialog } from '@/components/booklet-name-dialog';
import { BookletNumberGrid, numberFields } from '@/components/booklet-number-grid';
import { BookletScanner } from '@/components/booklet-scanner';
import { DetailTabs } from '@/components/detail-tabs';
import { PageButton, PageShell, useBuddyBack } from '@/components/page-shell';
import { RedateVisitsDialog } from '@/components/redate-visits-dialog';
import { bookletPercent } from '@/components/stamp-booklet-card';
import { StampBookletMap } from '@/components/stamp-booklet-map';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { deleteStampBooklet, deleteStamping, renameStampBooklet, setPrimaryStampBooklet, updateStampingDates, type VisitStamping } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm-action';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useOfflineVisits } from '@/lib/offline-visits';
import { useAuthorizedRequest, useBookletVisitsQuery, useStampBookletsQuery, useStampsOverviewQuery } from '@/lib/queries';
import { stampLabel, useQuickBookletStamps, visitTime, type RemovedVisit } from '@/lib/quick-booklet-stamps';
import { formatVisitDay, redateVisits } from '@/lib/redate-visits';

const TABS = [{ key: 'list', label: 'Liste' }, { key: 'numbers', label: 'Nummern' }, { key: 'map', label: 'Karte' }] as const;

export default function StampBookletScreen() {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const back = useBuddyBack('/booklets');
  const params = useLocalSearchParams<{ id?: string }>();
  const { canPerformWrites, isAuthenticated, isOffline } = useAuth();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const offlineVisits = useOfflineVisits();
  const bookletsQuery = useStampBookletsQuery();
  const booklet = bookletsQuery.data?.find((item) => item.ID === params.id);
  // Only once the booklets are known: loading them moves older visits into the first one.
  const visitsQuery = useBookletVisitsQuery(booklet?.ID);
  const overview = useStampsOverviewQuery();
  const [tab, setTab] = useState<typeof TABS[number]['key']>('list');
  // Day for stamps set in the number overview, null for today.
  const [day, setDay] = useState<Date | null>(null);
  // Stamps set on another device must be known before a tap can add a second visit.
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [redating, setRedating] = useState<VisitStamping | null>(null);
  const [toast, setToast] = useState({ message: '', run: 0, visible: false });
  const showToast = (message: string) => setToast(({ run }) => ({ message, run: run + 1, visible: true }));
  const quick = useQuickBookletStamps(booklet, visitsQuery.data, showToast);
  const { visits } = quick;
  const stamps = overview.data?.stamps;

  const { refetch: refetchVisits } = visitsQuery;
  const checking = tab === 'numbers' && !checked && canPerformWrites && Boolean(booklet);
  useEffect(() => {
    if (!checking) return;
    let active = true;
    void refetchVisits().finally(() => { if (active) setChecked(true); });
    return () => { active = false; };
  }, [checking, refetchVisits]);

  // The server counts the same numbers; until it has reloaded, changed fields make the difference.
  const visitedCount = useMemo(() => {
    const count = (list: readonly VisitStamping[]) => numberFields(stamps ?? [], list).regular.filter((field) => field.visitCount).length;
    return booklet && (visits && visitsQuery.data ? booklet.visitedCount + count(visits) - count(visitsQuery.data) : booklet.visitedCount);
  }, [booklet, stamps, visits, visitsQuery.data]);
  const bookletStamps = useMemo(() => {
    const visited = new Set(visits?.map((visit) => visit.stamp_ID));
    return stamps?.filter((stamp) => visited.has(stamp.ID)) ?? [];
  }, [stamps, visits]);
  const rows = useMemo(() => {
    // The overview is sorted like the booklet; visits to closed locations follow at the end.
    const position = new Map(stamps?.map((stamp, index) => [stamp.ID, index]));
    return (visits ?? []).map((visit) => ({ visit, stamp: stamps?.[position.get(visit.stamp_ID ?? '') ?? -1] }))
      .sort((left, right) => (position.get(left.visit.stamp_ID ?? '') ?? Infinity) - (position.get(right.visit.stamp_ID ?? '') ?? Infinity) || 0);
  }, [stamps, visits]);

  if (!isAuthenticated) {
    return <SignInRequiredScreen showBack title="Deine Hefte" body="Melde dich an, um deine Stempelhefte zu sehen."
      onSignIn={() => router.push('/login' as never)} />;
  }

  if (!booklet) {
    const loading = !bookletsQuery.data && !bookletsQuery.error;
    return (
      <PageShell eyebrow="Meine Hefte" fallbackHref="/booklets" title={loading ? 'Heft' : 'Heft nicht gefunden'}>
        {loading ? <ActivityIndicator accessibilityLabel="Heft wird geladen" color={colors.buddy.icon} />
          : <Text style={styles.text}>{bookletsQuery.error ? 'Das Heft konnte nicht geladen werden. Prüfe deine Verbindung.' : 'Dieses Heft gibt es nicht mehr.'}</Text>}
      </PageShell>
    );
  }

  async function run(action: (token: string) => Promise<unknown>, done: string, failed: string, success = false) {
    setBusy(true);
    try {
      await authorizedRequest(action);
      if (success) void triggerHaptic('success');
      showToast(done);
      return true;
    } catch (error) {
      void triggerHaptic('error');
      showToast(error instanceof Error && error.message ? `${failed} ${error.message}` : failed);
      return false;
    } finally {
      setBusy(false);
      // Also after a failure: a lost response may hide a saved change.
      void queryClient.invalidateQueries();
    }
  }

  // Online the number overview uploads after a short pause, which needs no notice.
  const waiting = offlineVisits.entries.filter((entry) => entry.bookletId === booklet.ID && (isOffline || !entry.quick)).length;
  const locked = busy || !canPerformWrites;
  const confirmPrimary = () => confirmAction({
    title: `„${booklet.name}“ als Primärheft?`,
    message: 'Fortschritt, Karte und Freundesvergleich zeigen dann dieses Heft. Verdiente Abzeichen und deine anderen Hefte bleiben erhalten.',
    confirmText: 'Festlegen',
    onConfirm: () => { void run((token) => setPrimaryStampBooklet(token, booklet.ID),
      `„${booklet.name}“ ist jetzt dein Primärheft.`, 'Das Primärheft konnte nicht gewechselt werden.', true); },
  });
  const confirmDelete = () => confirmAction({
    title: `„${booklet.name}“ löschen?`,
    message: `${visits ? `${visits.length} ${visits.length === 1 ? 'Stempel wird' : 'Stempel werden'}` : 'Alle Stempel in diesem Heft werden'} endgültig gelöscht. Abzeichen, die du nur mit diesem Heft verdient hast, verschwinden.`,
    confirmText: 'Heft löschen', destructive: true,
    onConfirm: () => { void run((token) => deleteStampBooklet(token, booklet.ID), 'Heft gelöscht.', 'Das Heft konnte nicht gelöscht werden.')
      .then((deleted) => { if (deleted) back(); }); },
  });
  const confirmRemoval = (visit: VisitStamping, name: string) => confirmAction({
    title: 'Stempel löschen?', message: `${name} wird aus „${booklet.name}“ entfernt.`, confirmText: 'Löschen', destructive: true,
    onConfirm: () => { void run((token) => deleteStamping(token, visit.ID), 'Stempel gelöscht.', 'Der Stempel konnte nicht gelöscht werden.')
      .then((deleted) => { if (deleted) offlineVisits.clearConfirmation?.(visit.ID); }); },
  });

  const header = (
    <View style={styles.header}>
      {bookletsQuery.data?.length === 1 ? null : booklet.isPrimary
        ? <Text style={styles.banner}>Dein Primärheft. Es bestimmt deinen Fortschritt.</Text>
        : <Text style={styles.banner}>Dieses Heft zählt nicht für deinen Fortschritt. Darin verdiente Abzeichen bleiben erhalten.</Text>}
      <View style={styles.stats}>
        {[
          [String(visitedCount), 'Besucht'],
          [`${bookletPercent({ ...booklet, visitedCount: visitedCount ?? 0 })} %`, 'Abschluss'],
          [booklet.firstVisitAt ? String(new Date(booklet.firstVisitAt).getFullYear()) : '–', 'Begonnen'],
        ].map(([value, label]) => (
          <View key={label} style={styles.stat}>
            <Text style={styles.statValue}>{value}</Text>
            <Text style={styles.hint}>{label}</Text>
          </View>
        ))}
      </View>
      {waiting ? <Text style={styles.hint}>{waiting === 1 ? '1 Stempel wartet' : `${waiting} Stempel warten`} auf die Übertragung.</Text> : null}
      <DetailTabs active={tab} onSelect={setTab} tabs={TABS} />
    </View>
  );

  return (
    <PageShell eyebrow="Meine Hefte" fallbackHref="/booklets" scroll={false} title={booklet.name}>
      {tab === 'map' ? (
        <ScrollView contentContainerStyle={styles.mapContent} style={styles.fill}>
          {header}
          <View style={styles.map}>
            <StampBookletMap isOffline={isOffline} onStampPress={(id) => router.push(`/stamps/${id}` as never)} stamps={bookletStamps} />
          </View>
        </ScrollView>
      ) : tab === 'numbers' && visits && stamps ? (
        <BookletNumberGrid day={day} disabled={checking || !quick.ready || (!canPerformWrites && !offlineVisits.isNative)} header={header}
          onDayChange={setDay} stamps={stamps} visits={visits}
          onToggle={(field) => {
            if (quick.toggle(field.places, day) !== 'repeated') return;
            confirmAction({
              title: `${stampLabel(field.stamp)}: ${field.visitCount} Besuche`,
              message: `${field.stamp.name} ist in diesem Heft mehrmals gestempelt. In der Liste siehst du jeden Besuch mit Datum und kannst ihn einzeln löschen.`,
              confirmText: 'Zur Liste', onConfirm: () => setTab('list'),
            });
          }} />
      ) : (
        <FlatList
          ListEmptyComponent={visits && tab === 'list'
            ? <Text style={styles.text}>In diesem Heft ist noch kein Stempel. Trage Stempel unter „Nummern“ nach oder wähle das Heft beim Stempeln aus.</Text>
            : visitsQuery.error || (visits && overview.error) ? <Text accessibilityRole="alert" style={styles.text}>Die Stempel konnten nicht geladen werden. Prüfe deine Verbindung.</Text>
              : <ActivityIndicator accessibilityLabel="Stempel werden geladen" color={colors.buddy.icon} />}
          ListHeaderComponent={header}
          contentContainerStyle={styles.listContent}
          data={tab === 'list' ? rows : []}
          keyExtractor={({ visit }) => visit.ID}
          renderItem={({ item: { visit, stamp } }) => {
            const name = stamp?.name ?? 'Stempelstelle';
            const time = visitTime(visit);
            const fixed = locked || Boolean(visit.pendingSync);
            return (
              <View style={styles.row}>
                <Pressable accessibilityRole="button" onPress={() => router.push(`/stamps/${visit.stamp_ID}` as never)}
                  style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
                  <Text style={styles.number}>{stamp?.number || '–'}</Text>
                  <View style={styles.fill}>
                    <Text style={styles.name}>{name}</Text>
                    <Text style={styles.hint}>{time ? formatVisitDay(new Date(time)) : 'Ohne Datum'}</Text>
                  </View>
                </Pressable>
                <Pressable accessibilityLabel={`Datum von ${name} ändern`} accessibilityRole="button" disabled={fixed}
                  onPress={() => setRedating(visit)} style={[styles.icon, fixed && styles.disabled]}>
                  <Feather color={colors.buddy.icon} name="calendar" size={18} />
                </Pressable>
                <Pressable accessibilityLabel={`Stempel ${name} löschen`} accessibilityRole="button" disabled={fixed}
                  onPress={() => confirmRemoval(visit, name)} style={[styles.icon, fixed && styles.disabled]}>
                  <Feather color={colors.buddy.error} name="trash-2" size={18} />
                </Pressable>
              </View>
            );
          }}
          style={styles.fill}
        />
      )}
      {quick.undoable.length ? <UndoBar onUndo={quick.restore} removed={quick.undoable} /> : null}
      {/* In the overview the bar takes this place, so it never covers the number just tapped. */}
      {tab === 'numbers' && quick.undoable.length ? null : (
        <View style={styles.footer}>
          {booklet.isPrimary ? null : <PageButton disabled={locked} label="Als Primärheft festlegen" onPress={confirmPrimary} />}
          <View style={styles.actions}>
            <TextAction disabled={locked} label="Umbenennen" onPress={() => setRenaming(true)} />
            <TextAction disabled={locked} label="Per Kamera erfassen" onPress={() => setScanning(true)} />
            {booklet.isPrimary ? null : <TextAction danger disabled={locked} label="Löschen" onPress={confirmDelete} />}
          </View>
        </View>
      )}
      {renaming ? (
        <BookletNameDialog initialName={booklet.name} onCancel={() => setRenaming(false)} onSave={async (name) => {
          await authorizedRequest((token) => renameStampBooklet(token, booklet.ID, name));
          setRenaming(false);
          await queryClient.invalidateQueries({ queryKey: ['stamp-booklets'] });
        }} />
      ) : null}
      {redating ? (
        <RedateVisitsDialog disabled={locked} onCancel={() => setRedating(null)}
          plan={{ visits: [{ id: redating.ID, visitedAt: visitTime(redating) || new Date().toISOString() }], unvisitedCount: 0, repeatedCount: 0 }}
          onSave={(day) => {
            setRedating(null);
            const changes = redateVisits([{ id: redating.ID, visitedAt: visitTime(redating) || new Date().toISOString() }], day);
            void run((token) => updateStampingDates(token, changes), `Auf den ${formatVisitDay(day)} umdatiert.`, 'Das Datum konnte nicht gespeichert werden.', true);
          }} />
      ) : null}
      {scanning ? <BookletScanner booklet={booklet} onClose={() => setScanning(false)} /> : null}
      <StampingSuccessToast key={toast.run} message={toast.message} topOffset={insets.top + 10} visible={toast.visible}
        onHide={() => setToast((current) => ({ ...current, visible: false }))} />
    </PageShell>
  );
}

/** Stays until the booklet is left, so an accidental removal does not pass unnoticed. */
function UndoBar({ removed, onUndo }: { removed: RemovedVisit[]; onUndo: (removed: RemovedVisit) => void }) {
  const styles = useStyles();
  const last = removed[removed.length - 1];
  const time = visitTime(last.visit);
  const more = removed.length - 1;
  return (
    <View style={styles.undo}>
      <Text accessibilityLiveRegion="polite" style={styles.undoText}>
        {stampLabel(last.stamp)} entfernt{time ? `, Besuch vom ${formatVisitDay(new Date(time))}` : ''}.{more ? ` Davor ${more === 1 ? 'ein weiterer' : `${more} weitere`}.` : ''}
      </Text>
      <Pressable accessibilityLabel={`${stampLabel(last.stamp)} wiederherstellen`} accessibilityRole="button" onPress={() => onUndo(last)}
        style={({ pressed }) => [styles.textAction, pressed && styles.pressed]}>
        <Text style={styles.textActionLabel}>Rückgängig</Text>
      </Pressable>
    </View>
  );
}

function TextAction({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled: boolean; danger?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.textAction, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text style={[styles.textActionLabel, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  header: { gap: 14, paddingBottom: 14 },
  banner: { padding: 14, overflow: 'hidden', borderRadius: 16, backgroundColor: colors.buddy.secondary, color: colors.buddy.onSecondary, fontSize: 14, lineHeight: 20 },
  stats: { flexDirection: 'row', paddingVertical: 14, borderRadius: 20, backgroundColor: colors.buddy.card },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { color: colors.buddy.titleText, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  text: { paddingVertical: 12, color: colors.buddy.body, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  listContent: { paddingHorizontal: 28, paddingTop: 8, paddingBottom: 16 },
  mapContent: { flexGrow: 1, paddingHorizontal: 28, paddingTop: 8, paddingBottom: 16 },
  map: { flex: 1, minHeight: 300, overflow: 'hidden', borderRadius: 20 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.buddy.border },
  rowMain: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  number: {
    minWidth: 40, paddingHorizontal: 6, paddingVertical: 8, overflow: 'hidden', borderRadius: 12, textAlign: 'center',
    backgroundColor: colors.buddy.selected, color: colors.buddy.icon, fontSize: 13, fontWeight: '700',
  },
  name: { color: colors.buddy.titleText, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  icon: { width: 40, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  undo: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, marginHorizontal: 28, marginVertical: 8, paddingHorizontal: 14,
    borderRadius: 16, backgroundColor: colors.buddy.secondary,
  },
  undoText: { flexGrow: 1, flexShrink: 1, flexBasis: 160, paddingVertical: 8, color: colors.buddy.onSecondary, fontSize: 14, lineHeight: 20 },
  footer: { gap: 4, paddingHorizontal: 28, paddingTop: 12, paddingBottom: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around' },
  textAction: { minHeight: Layout.touchTarget, justifyContent: 'center', paddingHorizontal: 4 },
  textActionLabel: { color: colors.buddy.onSecondary, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  danger: { color: colors.buddy.error },
  disabled: { opacity: 0.48 },
  pressed: { opacity: 0.88 },
}));
