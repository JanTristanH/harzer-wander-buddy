import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';

import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { BookletNameDialog } from '@/components/booklet-name-dialog';
import { PageButton, PageShell } from '@/components/page-shell';
import { StampBookletCard } from '@/components/stamp-booklet-card';
import { BuddyColors } from '@/constants/theme';
import { createStampBooklet } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAuthorizedRequest, useStampBookletsQuery } from '@/lib/queries';

const MAX_BOOKLETS = 10;

export default function StampBookletsScreen() {
  const router = useRouter();
  const { canPerformWrites, isAuthenticated } = useAuth();
  const { data: booklets, error, refetch } = useStampBookletsQuery();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  // Kept across retries, so a lost response cannot create the booklet twice.
  const newId = useRef('');
  const [creating, setCreating] = useState(false);

  if (!isAuthenticated) {
    return <SignInRequiredScreen showBack title="Deine Hefte" body="Melde dich an, um deine Stempelhefte zu verwalten."
      onSignIn={() => router.push('/login' as never)} />;
  }

  const single = booklets?.length === 1;
  const full = (booklets?.length ?? 0) >= MAX_BOOKLETS;
  return (
    <PageShell eyebrow="Profil" title="Meine Hefte"
      subtitle={!booklets ? undefined : single
        ? 'Ein Heft reicht völlig aus. Weitere sind optional, zum Beispiel für eine zweite Runde oder das Heft deines Kindes.'
        : 'Dein Primärheft bestimmt Fortschritt, Karte und Freundesvergleich. In die anderen Hefte kannst du jederzeit schauen und stempeln.'}>
      {booklets ? booklets.map((booklet) => (
        <StampBookletCard key={booklet.ID} booklet={booklet} showRole={!single} onPress={() => router.push(`/booklets/${booklet.ID}` as never)} />
      )) : error ? <>
        <Text accessibilityRole="alert" style={styles.text}>Deine Hefte konnten nicht geladen werden. Prüfe deine Verbindung.</Text>
        <PageButton label="Erneut versuchen" onPress={() => { void refetch(); }} variant="secondary" />
      </> : <ActivityIndicator accessibilityLabel="Hefte werden geladen" color={BuddyColors.icon} />}
      {booklets ? <>
        <PageButton disabled={!canPerformWrites || full} icon="plus" label="Neues Heft anlegen" variant={single ? 'secondary' : 'primary'} onPress={() => {
          newId.current = Crypto.randomUUID();
          setCreating(true);
        }} />
        {full ? <Text style={styles.text}>Du hast die Höchstzahl von {MAX_BOOKLETS} Heften erreicht.</Text>
          : !canPerformWrites ? <Text style={styles.text}>Neue Hefte kannst du nur online anlegen.</Text> : null}
      </> : null}
      {creating ? (
        <BookletNameDialog onCancel={() => setCreating(false)} onSave={async (name, isPrimary) => {
          await authorizedRequest((token) => createStampBooklet(token, { ID: newId.current, name, isPrimary }));
          setCreating(false);
          // A new primary booklet changes progress everywhere.
          await queryClient.invalidateQueries(isPrimary ? undefined : { queryKey: ['stamp-booklets'] });
        }} />
      ) : null}
    </PageShell>
  );
}

const styles = StyleSheet.create({
  text: { color: BuddyColors.body, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
