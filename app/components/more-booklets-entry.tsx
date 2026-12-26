import Feather from '@expo/vector-icons/Feather';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NewBookletDialog } from '@/components/new-booklet-dialog';
import { AppColors, BuddyColors, Radii } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { useStampBookletsQuery } from '@/lib/queries';

/** Last row of the group selection: creates a booklet without leaving the selection. */
export function AddBookletRow({ onCreated }: { onCreated: (id: string) => void }) {
  const { canPerformWrites } = useAuth();
  const [creating, setCreating] = useState(false);
  const hint = canPerformWrites ? 'Für Kind, Hund oder eine zweite Runde' : 'Nur mit Internetverbindung';
  return (
    <>
      <Pressable accessibilityLabel={`Weiteres Heft hinzufügen. ${hint}`} accessibilityRole="button"
        accessibilityState={{ disabled: !canPerformWrites }} disabled={!canPerformWrites}
        onPress={() => setCreating(true)} testID="group-add-booklet"
        style={({ pressed }) => [styles.row, !canPerformWrites && styles.disabled, pressed && styles.pressed]}>
        <View style={styles.icon}><Feather color={BuddyColors.icon} name="plus" size={20} /></View>
        <View style={styles.body}>
          <Text style={styles.name}>Weiteres Heft hinzufügen</Text>
          <Text style={styles.hint}>{hint}</Text>
        </View>
      </Pressable>
      {creating ? (
        <NewBookletDialog canBePrimary={false} onCancel={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); onCreated(id); }} />
      ) : null}
    </>
  );
}

/** Below the friends list. Only for people with a single booklet; the others know the feature. */
export function CompanionBookletCard() {
  const router = useRouter();
  const { canPerformWrites } = useAuth();
  const { data: booklets } = useStampBookletsQuery();
  const [creating, setCreating] = useState(false);
  // Stays mounted while creating: the refreshed list already holds the second booklet.
  if (!creating && (booklets?.length !== 1 || !canPerformWrites)) return null;
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setCreating(true)} testID="companion-booklet-card"
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <View style={styles.icon}><Feather color={BuddyColors.icon} name="book" size={20} /></View>
        <View style={[styles.body, styles.cardBody]}>
          <Text style={styles.cardTitle}>Wandert jemand ohne App mit?</Text>
          <Text style={styles.cardCopy}>Führe für Kind oder Hund ein eigenes Heft und nimm es in deine Wandergruppe auf.</Text>
          <Text style={styles.link}>Weiteres Heft anlegen →</Text>
        </View>
      </Pressable>
      {creating ? (
        <NewBookletDialog canBePrimary={false} onCancel={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); router.push(`/booklets/${id}` as never); }} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 9, paddingHorizontal: 11, paddingVertical: 9,
    borderRadius: Radii.card, borderWidth: 1, borderStyle: 'dashed', borderColor: BuddyColors.inputBorderStrong,
  },
  icon: { width: 42, height: 42, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: BuddyColors.illustration },
  body: { flex: 1, gap: 2 },
  name: { color: AppColors.text, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  hint: { color: BuddyColors.body, fontSize: 12, lineHeight: 16 },
  card: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 16, padding: 16,
    borderRadius: Radii.card, borderWidth: 1, borderColor: BuddyColors.border, backgroundColor: BuddyColors.card,
  },
  cardBody: { gap: 4 },
  cardTitle: { color: BuddyColors.titleText, fontSize: 16, lineHeight: 21, fontWeight: '700' },
  cardCopy: { color: BuddyColors.body, fontSize: 14, lineHeight: 20 },
  link: { color: BuddyColors.link, fontSize: 14, lineHeight: 20, fontWeight: '600', marginTop: 4 },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.86 },
});
