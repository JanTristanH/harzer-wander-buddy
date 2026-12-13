import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BadgeButton, badgeStyles as s } from '@/components/badge-ui';
import { SectionCard } from '@/components/section-card';
import { AppColors } from '@/constants/theme';
import { confirmAction } from '@/lib/confirm-action';
import { addDogVisit, editDogVisit, useDogHistory, type DogVisit } from '@/lib/dog-visits';

function formatDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseDogDate(text: string) {
  const match = /^(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)$/.exec(text);
  if (!match) return;
  const [, day, month, year, hour, minute] = match.map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  if (formatDate(date) === text && date.getTime() <= Date.now()) return date.toISOString();
}

export function DogVisitManager({ userId, stampId, title, onClose, onDetails }: {
  userId: string; stampId: string; title: string; onClose: () => void; onDetails?: () => void;
}) {
  const history = useDogHistory(userId);
  const entries = history?.filter(entry => entry.stampId === stampId)
    .sort((a, b) => (b.visitedAt ?? '').localeCompare(a.visitedAt ?? ''));
  const [editing, setEditing] = useState<DogVisit>();
  const [date, setDate] = useState(() => formatDate(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function select(entry?: DogVisit) {
    setEditing(entry);
    setDate(formatDate(entry?.visitedAt ? new Date(entry.visitedAt) : new Date()));
    setError('');
  }

  async function save(remove?: DogVisit) {
    const timestamp = parseDogDate(date);
    if (!remove && !timestamp) {
      setError('Gib ein gültiges Datum mit Uhrzeit ein. Der Besuch darf nicht in der Zukunft liegen.');
      return;
    }
    setBusy(true);
    try {
      if (remove) await editDogVisit(userId, remove.id, null);
      else if (editing) await editDogVisit(userId, editing.id, timestamp!);
      else await addDogVisit(userId, stampId, timestamp);
      select();
    } catch { setError('Speichern fehlgeschlagen. Bitte versuche es erneut.'); }
    finally { setBusy(false); }
  }

  return <Modal transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.sheet} contentContainerStyle={s.card}>
        <Text style={s.heading}>{title}</Text>
        <Text style={s.text}>{editing ? 'Besuch bearbeiten' : 'Besuch hinzufügen'} · TT.MM.JJJJ HH:MM</Text>
        <TextInput accessibilityLabel="Besuchsdatum und Uhrzeit" style={styles.input} value={date} onChangeText={setDate} />
        {!!error && <Text accessibilityRole="alert" style={s.text}>{error}</Text>}
        <BadgeButton disabled={busy || !entries} onPress={() => void save()}>{editing ? 'Änderung speichern' : 'Besuch speichern'}</BadgeButton>
        {editing && <BadgeButton secondary onPress={() => select()}>Abbrechen</BadgeButton>}
        <Text style={s.heading}>Bisherige Besuche</Text>
        {!entries?.length && <Text style={s.text}>{history === null ? 'Lesen fehlgeschlagen.' : 'Noch keine Besuche.'}</Text>}
        {entries?.map(entry => <View key={entry.id} style={styles.row}>
          <Pressable accessibilityRole="button" disabled={busy} style={styles.date} onPress={() => select(entry)}>
            <Text style={styles.link}>{entry.visitedAt ? formatDate(new Date(entry.visitedAt)) : 'Datum ergänzen'} · Bearbeiten</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} style={styles.remove} onPress={() => confirmAction({
            title: 'Hundebesuch löschen?', message: 'Deine eigenen Besuche bleiben erhalten.',
            confirmText: 'Löschen', destructive: true, onConfirm: () => void save(entry),
          })}><Text style={{ color: '#973e32' }}>Löschen</Text></Pressable>
        </View>)}
        {onDetails && <BadgeButton secondary onPress={onDetails}>Stempelstelle öffnen</BadgeButton>}
        <BadgeButton secondary onPress={onClose}>Fertig</BadgeButton>
      </ScrollView>
    </View>
  </Modal>;
}

export function DogVisitCard({ userId, stampId, name, onProfile }: { userId: string; stampId: string; name?: string; onProfile?: () => void }) {
  const history = useDogHistory(userId);
  const count = history?.filter(entry => entry.stampId === stampId).length;
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function stamp() {
    setSaving(true);
    setFailed(false);
    try { await addDogVisit(userId, stampId); }
    catch { setFailed(true); }
    finally { setSaving(false); }
  }
  return <SectionCard title={name || 'Mein Hund'}>
    <Text style={s.text}>{history === null ? 'Besuche konnten nicht geladen werden.' : count === undefined
      ? 'Besuche werden geladen …' : count ? `${count} ${count === 1 ? 'Besuch' : 'Besuche'} auf diesem Gerät` : 'Noch keine Besuche.'}</Text>
    {failed && <Text accessibilityRole="alert">Speichern fehlgeschlagen. Bitte versuche es erneut.</Text>}
    <BadgeButton disabled={!history || saving} onPress={stamp}>{`Für ${name || 'meinen Hund'} stempeln`}</BadgeButton>
    <BadgeButton secondary disabled={!history || saving} onPress={() => setOpen(true)}>Besuche verwalten</BadgeButton>
    {onProfile && <Pressable accessibilityRole="button" onPress={onProfile} style={styles.remove}>
      <Text style={styles.link}>{name ? 'Vier-Pfoten-Wanderpass öffnen' : 'Hundeprofil anlegen'}</Text>
    </Pressable>}
    {open && <DogVisitManager userId={userId} stampId={stampId} title={name || 'Mein Hund'} onClose={() => setOpen(false)} />}
  </SectionCard>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#14241877', justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '85%', flexGrow: 0, borderRadius: 20, backgroundColor: AppColors.surface },
  input: { borderWidth: 1, borderColor: AppColors.border, borderRadius: 12, padding: 12, fontSize: 17, color: AppColors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  date: { flex: 1, paddingVertical: 12 },
  remove: { paddingVertical: 12 },
  link: { color: AppColors.primary, fontWeight: '600' },
});
