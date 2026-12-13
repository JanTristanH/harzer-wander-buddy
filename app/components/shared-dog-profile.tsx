import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BadgeArtwork } from '@/components/badge-artwork';
import { BadgeButton, badgeStyles as s } from '@/components/badge-ui';
import { DogBadges } from '@/components/dog-badges';
import { FriendAvatar } from '@/components/friends-list';
import { fetchSharedDog, type SharedDog } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { earnedDogBadges } from '@/lib/dog-profile';

// Shared profiles are deliberately not persisted. Recheck access when opening the profile.
export function SharedDogProfile({ userId }: { userId: string }) {
  const { accessToken, isOffline } = useAuth();
  const [dog, setDog] = useState<SharedDog | null>(null);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!accessToken || isOffline) return;
    let active = true;
    let generation = 0;
    async function read(token: string) {
      const current = ++generation;
      const result = await fetchSharedDog(token, userId).catch(() => null);
      if (active && generation === current) {
        setDog(result);
        setOpen(!!result && request > 0);
      }
    }
    void read(accessToken);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void read(accessToken);
      else { generation++; setDog(null); setOpen(false); }
    });
    return () => { active = false; sub.remove(); setDog(null); setOpen(false); };
  }, [accessToken, isOffline, userId, request]));

  if (!dog || !accessToken || isOffline) return null;
  const frame = earnedDogBadges(dog.count).find(level => level[2] === dog.frame);
  const close = () => { setOpen(false); setRequest(0); };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`Hundeprofil von ${dog.name} öffnen`}
      style={[s.card, s.row]} onPress={() => setRequest(value => value + 1)}>
      <FriendAvatar name={dog.name} image={dog.picture} index={0} radius={22} size={44} />
      <View style={{ flex: 1 }}>
        <Text style={s.heading}>{dog.name}</Text>
        <Text style={s.text}>Vier-Pfoten-Wanderpass öffnen</Text>
      </View>
    </Pressable>
    <Modal visible={open} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={s.page}>
        <ScrollView contentContainerStyle={s.content}>
          <BadgeButton secondary onPress={close}>Zurück zum Profil</BadgeButton>
          <View style={[s.card, { alignItems: 'center' }]}>
            <BadgeArtwork frame={frame?.[2]} image={dog.picture} initials={dog.name.slice(0, 2)} size={126} />
            <Text style={s.title}>{dog.name}</Text>
            <Text style={s.text}>{dog.count} von 222 Stempeln</Text>
          </View>
          <DogBadges count={dog.count} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </>;
}
