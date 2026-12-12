import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SectionCard } from '@/components/section-card';
import { AppColors as colors } from '@/constants/theme';
import { DOG_LEVELS, dogPassEntries } from '@/lib/dog-profile';
import { useHikingGroup } from '@/lib/hiking-group';
import { useFilteredStampsOverviewQuery } from '@/lib/queries';

export default function DogScreen() {
  const { dog } = useHikingGroup();
  const router = useRouter();
  const catalog = useFilteredStampsOverviewQuery('validToday', { enabled: !!dog });
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const entries = dogPassEntries(catalog.data?.stamps ?? [], dog?.visits ?? new Set());
  const count = entries.filter(stamp => dog?.visits?.has(stamp.ID)).length;
  const next = DOG_LEVELS.find(([goal]) => count < goal);
  const name = draft ?? dog?.name ?? '';

  async function save() {
    if (!dog || !name.trim()) return;
    setSaving(true);
    setFailed(false);
    try {
      await dog.save(name);
      setDraft(undefined);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  return <SafeAreaView style={styles.page} edges={['bottom']}>
    <Stack.Screen options={{ title: 'Hundeprofil', headerShown: true, headerBackTitle: 'Zurück' }} />
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!dog ? <Text>Bitte melde dich an, um dein Hundeprofil zu öffnen.</Text>
        : dog.loadError ? <Text>Das Hundeprofil konnte nicht geladen werden.</Text>
        : dog.name === undefined ? <Text>Profil wird geladen …</Text>
        : <>
          <View style={styles.hero}>
            <Text style={styles.kicker}>VIER-PFOTEN-WANDERPASS</Text>
            <Text style={styles.name}>{dog.name || 'Dein Hund'}</Text>
            {!dog.name || draft !== undefined ? <>
              <TextInput accessibilityLabel="Name deines Hundes" placeholder="Name deines Hundes"
                style={styles.input} maxLength={32} editable={!saving} value={name} onChangeText={setDraft} />
              <Pressable accessibilityRole="button" disabled={!name.trim() || saving} onPress={save}
                style={[styles.save, (!name.trim() || saving) && { opacity: 0.6 }]}>
                <Text style={styles.label}>{dog.name ? 'Namen speichern' : 'Profil anlegen'}</Text>
              </Pressable>
              {failed && <Text style={styles.light}>Speichern fehlgeschlagen. Bitte erneut versuchen.</Text>}
            </> : <Pressable accessibilityRole="button" onPress={() => setDraft(name)} style={styles.action}>
              <Text style={styles.light}>Name ändern</Text>
            </Pressable>}
          </View>
          {dog.name ? <SectionCard title="In der Wandergruppe" action={
            <Switch accessibilityLabel="In der Wandergruppe" value={dog.selected} onValueChange={dog.select}
              trackColor={{ true: colors.primary }} />
          }>
            <Text style={styles.copy}>Wähle „Für Gruppe stempeln“, um gemeinsam zu sammeln.</Text>
          </SectionCard> : null}
          {dog.visits === null || (!catalog.data && catalog.error) ? <Text>Der Wanderpass konnte nicht geladen werden.</Text>
            : !dog.visits || !catalog.data ? <Text>Wanderpass wird geladen …</Text> : <>
              <SectionCard title={`${count} von 222 Stempeln`}>
                <View style={styles.track}><View style={[styles.fill, { width: `${100 * count / 222}%` }]} /></View>
                <Text style={styles.copy}>{next ? `Noch ${next[0] - count} bis ${next[1]}` : 'Alle Stempel gesammelt!'}</Text>
                {DOG_LEVELS.map(([goal, title]) => <View key={goal} style={styles.row}>
                  <Text style={count >= goal ? styles.label : styles.copy}>{count >= goal ? '✓ ' : ''}{title}</Text>
                  <Text style={styles.copy}>{goal}</Text>
                </View>)}
              </SectionCard>
              <SectionCard title="Stempelstellen">
                <View style={styles.row}>
                  {[false, true].map(value => <Pressable key={String(value)} accessibilityRole="button"
                    accessibilityState={{ selected: open === value }} onPress={() => setOpen(value)}
                    style={[styles.tab, open === value && styles.active]}>
                    <Text style={open === value ? styles.light : styles.label}>{value ? 'Offen' : 'Besucht'}</Text>
                  </Pressable>)}
                </View>
                {!open && !count && <Text style={styles.copy}>Unter „Offen“ kannst du die erste Stempelstelle auswählen.</Text>}
                {entries.filter(stamp => dog.visits!.has(stamp.ID) !== open).map(stamp =>
                  <Pressable key={stamp.ID} accessibilityRole="button" style={styles.action}
                    onPress={() => router.push(`/stamps/${stamp.ID}` as never)}>
                    <Text style={styles.label}>{stamp.number} · {stamp.name}</Text>
                  </Pressable>)}
              </SectionCard>
            </>}
          <Text style={styles.copy}>Nur auf diesem Gerät gespeichert. Jede reguläre Stempelnummer zählt einmal. Für die Auszeichnungen brauchst du das offizielle Papierheft.</Text>
        </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, gap: 16, maxWidth: 680, width: '100%', alignSelf: 'center' },
  hero: { padding: 20, backgroundColor: colors.primaryStrong, borderRadius: 22, gap: 10 },
  kicker: { color: colors.subtle, fontSize: 12, letterSpacing: 1.5 },
  name: { color: colors.surface, fontWeight: '700', fontSize: 30 },
  light: { color: colors.surface, fontSize: 15 },
  input: { padding: 14, fontSize: 17, backgroundColor: colors.surface, borderRadius: 12, color: colors.text },
  save: { padding: 14, alignItems: 'center', backgroundColor: colors.subtle, borderRadius: 12 },
  label: { color: colors.primaryStrong, fontSize: 16, fontWeight: '600' },
  copy: { color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tab: { flex: 1, alignItems: 'center', padding: 12, borderRadius: 22, backgroundColor: colors.subtle },
  active: { backgroundColor: colors.primary },
  action: { justifyContent: 'center', minHeight: 44 },
  track: { height: 8, backgroundColor: colors.subtle, borderRadius: 4 },
  fill: { height: 8, backgroundColor: colors.primary, borderRadius: 4 },
});
