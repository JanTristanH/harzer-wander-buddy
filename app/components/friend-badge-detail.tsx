import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { BadgeArtwork } from '@/components/badge-artwork';
import { BadgeButton, BadgeLoadState, BadgePage, BadgeProgress, useBadgeStyles } from '@/components/badge-ui';
import { useBadgeAlbum } from '@/lib/badges';
import { useUserProfileOverviewQuery } from '@/lib/queries';

/**
 * A badge opened from another person's profile. The server only sends the badges this person
 * chose to show, without visits, progress or dates, so the page explains just the achievement.
 */
export function FriendBadgeDetail({ badgeId, userId }: { badgeId: string; userId: string }) {
  const s = useBadgeStyles();
  const router = useRouter();
  const theirs = useBadgeAlbum(userId);
  const mine = useBadgeAlbum();
  const { data: profile } = useUserProfileOverviewQuery(userId);
  const firstName = profile?.name.trim().split(' ')[0];
  const name = firstName || 'Diese Person';
  const entry = theirs.data?.entries.find((e) => e.id === badgeId);
  const own = mine.data?.entries.find((e) => e.id === badgeId);
  const others = theirs.data?.selection.featured.flatMap((id) =>
    id === badgeId ? [] : theirs.data.entries.filter((e) => e.id === id)) ?? [];

  return (
    <BadgePage title={firstName ? `Abzeichen von ${firstName}` : 'Abzeichen'}>
      {!theirs.data ? (
        <BadgeLoadState error={theirs.error} loadingText="Abzeichen werden geladen …" retry={() => void theirs.refetch()} />
      ) : !entry ? (
        <Text style={s.text}>{name} zeigt dieses Abzeichen nicht im Profil.</Text>
      ) : (
        <>
          {theirs.error ? (
            <Text style={[s.text, s.notice]}>Aktualisierung fehlgeschlagen. Gespeicherter Stand.</Text>
          ) : null}
          <View style={s.center}>
            <BadgeArtwork entry={entry} size={230} />
            <Text style={[s.title, { textAlign: 'center' }]}>{entry.name}</Text>
            <Text style={[s.text, s.status]}>✓ {name} hat es erreicht</Text>
          </View>
          <View style={s.card}>
            <Text style={s.heading}>Dafür hat {name} gesammelt</Text>
            <Text style={s.text}>{entry.condition}</Text>
          </View>
          {own ? (
            <View style={s.card}>
              <Text style={s.heading}>Und du?</Text>
              <Text style={s.text}>
                {own.unlocked ? '✓ Du hast dieses Abzeichen auch erreicht.' : 'Du hast dieses Abzeichen noch nicht erreicht.'}
              </Text>
              {own.unlocked ? null : <BadgeProgress entry={own} />}
              <BadgeButton onPress={() => router.push(`/profile/badges/${encodeURIComponent(badgeId)}` as never)}>
                {own.unlocked ? 'Mein Abzeichen ansehen' : 'Mein Fortschritt im Detail'}
              </BadgeButton>
            </View>
          ) : null}
          {others.length ? (
            <View style={s.card}>
              <Text style={s.heading}>{name} zeigt außerdem</Text>
              <View style={[s.row, { justifyContent: 'space-around', alignItems: 'flex-start' }]}>
                {others.map((other) => (
                  <Pressable
                    key={other.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${other.name} von ${name} ansehen`}
                    // Replaces the page, so "back" still leads to the profile.
                    onPress={() => router.replace({ pathname: '/profile/badges/[id]', params: { id: other.id, userId } })}
                    style={{ flex: 1, alignItems: 'center', gap: 8 }}
                  >
                    <BadgeArtwork entry={other} size={96} />
                    <Text style={[s.text, { textAlign: 'center' }]}>{other.name}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}
    </BadgePage>
  );
}
