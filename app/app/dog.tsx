import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Switch, Text } from 'react-native';

import { DogBadges } from '@/components/dog-badges';
import { badgeStyles as s } from '@/components/badge-ui';
import { DogProfileEditor } from '@/components/dog-profile-editor';
import { DogVisitManager } from '@/components/dog-visit-card';
import { ProfileErrorState, ProfileLoadingState, ProfileView } from '@/components/profile-view';
import { SectionCard } from '@/components/section-card';
import { AppColors } from '@/constants/theme';
import { dogPassEntries, earnedDogBadges, type DogProfile } from '@/lib/dog-profile';
import { useHikingGroup } from '@/lib/hiking-group';
import { buildTimelinePreview } from '@/lib/profile-timeline';
import { useFilteredStampsOverviewQuery } from '@/lib/queries';
import { isSpecialStamp } from '@/lib/stamp-catalog';

function DogAlbum({ dog, count }: { dog: DogProfile; count: number }) {
  const [shareError, setShareError] = useState(false);
  async function share(value: boolean) {
    setShareError(false);
    try { await dog.setShared(value); }
    catch { setShareError(true); }
  }
  return <>
    <SectionCard title="In der Wandergruppe" action={
      <Switch accessibilityLabel="In der Wandergruppe" value={dog.selected} onValueChange={dog.select}
        trackColor={{ true: AppColors.primary }} />
    }>
      <Text style={s.text}>Über „Für Gruppe stempeln“ sammelt ihr gemeinsam.</Text>
    </SectionCard>
    <SectionCard title="Über mein Profil erreichbar" action={
      <Switch accessibilityLabel="Über mein Profil erreichbar" value={dog.shared} onValueChange={share}
        disabled={!dog.online || dog.sharing} trackColor={{ true: AppColors.primary }} />
    }>
      <Text style={s.text}>Bestätigte Freunde sehen Name, Bild, Stempelstand und Abzeichen. Besuchsorte und Zeiten bleiben privat.</Text>
      <Text accessibilityLiveRegion="polite" style={s.text}>{shareError ? 'Freigabe konnte nicht bestätigt werden. Bitte erneut versuchen.'
        : !dog.online ? 'Offline · Freigabe nur online änderbar' : dog.failed ? 'Synchronisierung fehlgeschlagen.'
        : dog.pending || dog.sharing ? 'Synchronisierung ausstehend …' : dog.shared ? 'Für Freunde sichtbar' : 'Nur für dich sichtbar'}</Text>
    </SectionCard>
    <DogBadges count={count} />
  </>;
}

export default function DogScreen() {
  const { dog } = useHikingGroup();
  const router = useRouter();
  const catalog = useFilteredStampsOverviewQuery('validToday', { enabled: !!dog });
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [stampId, setStampId] = useState<string>();
  const stamps = catalog.data?.stamps ?? [];
  const entries = dogPassEntries(stamps, dog?.visits ?? new Set());
  const count = entries.filter(stamp => dog?.visits?.has(stamp.ID)).length;
  const header = <Stack.Screen options={{ title: editing ? 'Profil bearbeiten' : 'Hundeprofil', headerShown: true, headerBackTitle: 'Zurück' }} />;

  if (!dog || dog.loadError || dog.history === null || (!catalog.data && catalog.error)) {
    return <>{header}<ProfileErrorState title="Hundeprofil" body={dog ? 'Der Wanderpass konnte nicht geladen werden.' : 'Bitte melde dich an.'} /></>;
  }
  if (dog.name === undefined || !dog.history || !catalog.data) {
    return <>{header}<ProfileLoadingState label="Wanderpass wird geladen …" /></>;
  }
  if (!dog.name || editing) {
    return <>{header}<DogProfileEditor key={dog.owner} dog={dog} count={count} onDone={() => setEditing(false)} /></>;
  }

  const byId = new Map(stamps.map(stamp => [stamp.ID, stamp]));
  const visits = dog.history.map(entry => {
    const stamp = byId.get(entry.stampId);
    return { ...entry, stampName: stamp?.name ?? 'Ehemalige Stempelstelle', stampNumber: stamp?.number,
      heroImageUrl: stamp?.heroImageUrl || stamp?.image };
  }).sort((a, b) => (b.visitedAt ?? '').localeCompare(a.visitedAt ?? ''));
  const all = [...entries, ...stamps.filter(isSpecialStamp)].map(stamp => ({
    ...stamp, hasVisited: !!dog.visits?.has(stamp.ID),
  }));
  const visited = all.filter(stamp => stamp.hasVisited).length;
  const earned = earnedDogBadges(count);
  const selected = earned.find(level => level[2] === dog.frame);
  const current = stampId && byId.get(stampId);

  return <>
    {header}
    <ProfileView data={{
      onRefresh: dog.refresh,
      mode: 'dog', name: dog.name, avatarImage: dog.picture, subtitle: 'Vier-Pfoten-Wanderpass',
      headerAction: { type: 'edit', label: 'Profil bearbeiten', onPress: () => setEditing(true) },
      stats: [
        { label: 'Stempel', value: `${count}/222` },
        { label: 'Besuche', value: String(visits.length) },
        { label: 'Abzeichen', value: `${earned.length}/5` },
      ],
      dogAlbum: { frame: selected?.[2], title: selected?.[1], section: <DogAlbum dog={dog} count={count} /> },
      latestVisits: visits, latestVisitsEmptyText: 'Noch keine Besuche eingetragen.',
      timeline: buildTimelinePreview(visits), onVisitPress: setStampId,
      stampsTitle: 'Stempel verwalten',
      stampChips: [
        { key: 'all', label: `Alle: ${all.length}` },
        { key: 'visited', label: `Besucht: ${visited}` },
        { key: 'open', label: `Unbesucht: ${all.length - visited}` },
      ],
      activeStampChip: filter, onSelectStampChip: setFilter,
      stampItems: all.filter(stamp => filter === 'all' || stamp.hasVisited === (filter === 'visited'))
        .map(stamp => ({ kind: 'simple', stamp })),
      onStampPress: setStampId, emptyStampText: 'Keine passenden Stempelstellen.',
    }} />
    {stampId && <DogVisitManager key={stampId} stampId={stampId} userId={dog.owner}
      title={current ? `${current.number} · ${current.name}` : 'Ehemalige Stempelstelle'}
      onClose={() => setStampId(undefined)} onDetails={current ? () => {
        setStampId(undefined);
        router.push(`/stamps/${stampId}` as never);
      } : undefined} />}
  </>;
}
