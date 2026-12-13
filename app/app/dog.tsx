import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';

import { BadgeArtwork } from '@/components/badge-artwork';
import { badgeStyles as s } from '@/components/badge-ui';
import { DogProfileEditor } from '@/components/dog-profile-editor';
import { DogVisitManager } from '@/components/dog-visit-card';
import { ProfileErrorState, ProfileLoadingState, ProfileView } from '@/components/profile-view';
import { SectionCard } from '@/components/section-card';
import { AppColors } from '@/constants/theme';
import { DOG_LEVELS, dogPassEntries, earnedDogBadges, type DogProfile } from '@/lib/dog-profile';
import { useHikingGroup } from '@/lib/hiking-group';
import { buildTimelinePreview } from '@/lib/profile-timeline';
import { useFilteredStampsOverviewQuery } from '@/lib/queries';
import { isSpecialStamp } from '@/lib/stamp-catalog';

function DogAlbum({ dog, count }: { dog: DogProfile; count: number }) {
  const next = DOG_LEVELS.find(([goal]) => count < goal);
  return <>
    <SectionCard title="In der Wandergruppe" action={
      <Switch accessibilityLabel="In der Wandergruppe" value={dog.selected} onValueChange={dog.select}
        trackColor={{ true: AppColors.primary }} />
    }>
      <Text style={s.text}>Über „Für Gruppe stempeln“ sammelt ihr gemeinsam.</Text>
    </SectionCard>
    <SectionCard title="Vier-Pfoten-Abzeichen">
      <Text style={s.text}>{next ? `Noch ${next[0] - count} bis ${next[1]}` : 'Alle Abzeichen erreicht!'}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {DOG_LEVELS.map(([goal, title, frame]) => <View key={frame} accessible
          accessibilityLabel={`${title}, ${Math.min(count, goal)} von ${goal}`}
          style={{ alignItems: 'center', width: 102, gap: 5 }}>
          <BadgeArtwork frame={frame} size={78} locked={count < goal} initials="🐾" />
          <Text style={{ color: AppColors.text, textAlign: 'center', fontWeight: '600' }}>{title}</Text>
          <Text style={s.text}>{count >= goal ? '✓ Erreicht' : `${count} / ${goal}`}</Text>
        </View>)}
      </ScrollView>
      <Text style={{ color: AppColors.textMuted, fontSize: 13 }}>Jede reguläre Nummer zählt einmal. Für die Auszeichnungen brauchst du das offizielle Papierheft.</Text>
    </SectionCard>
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
