import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { BadgeArtwork } from '@/components/badge-artwork';
import { BadgeButton, badgeStyles as s } from '@/components/badge-ui';
import { ProfilePhotoEditor } from '@/components/profile-photo-editor';
import { AppColors } from '@/constants/theme';
import { earnedDogBadges, type DogProfile } from '@/lib/dog-profile';
import type { UploadableImage } from '@/lib/image-upload';

export function DogProfileEditor({ dog, count, onDone }: {
  dog: DogProfile; count: number; onDone: () => void;
}) {
  const [name, setName] = useState(dog.name ?? '');
  const [picture, setPicture] = useState(dog.picture);
  const [frame, setFrame] = useState(dog.frame);
  const [draft, setDraft] = useState<UploadableImage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const earned = earnedDogBadges(count);
  const active = earned.find(level => level[2] === frame);

  async function pick() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (result.canceled) return;
      const asset = result.assets[0];
      setDraft({ uri: asset.uri, fileName: asset.fileName || 'hund.jpg', mimeType: asset.mimeType || 'image/jpeg' });
      setError('');
    } catch { setError('Bild konnte nicht geöffnet werden.'); }
  }

  async function apply(image: UploadableImage) {
    setDraft(null);
    setBusy(true);
    try {
      const result = await manipulateAsync(image.uri, [{ resize: { width: 512 } }],
        { format: SaveFormat.JPEG, compress: 0.82, base64: true });
      if (!result.base64) throw new Error();
      setPicture('data:image/jpeg;base64,' + result.base64);
    } catch { setError('Bild konnte nicht verarbeitet werden.'); }
    finally { setBusy(false); }
  }

  async function save() {
    setBusy(true);
    try {
      await dog.save(name, picture, active?.[2]);
      onDone();
    } catch { setError('Profil konnte nicht gespeichert werden. Bitte erneut versuchen.'); }
    finally { setBusy(false); }
  }

  return <ScrollView style={s.page} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={{ alignSelf: 'center' }}>
      <BadgeArtwork frame={active?.[2]} image={picture} initials={name.trim().slice(0, 2).toUpperCase() || '🐾'} size={134} />
    </View>
    <View style={s.card}>
      <Text style={s.heading}>Name und Profilbild</Text>
      <TextInput accessibilityLabel="Name deines Hundes" placeholder="Name deines Hundes" maxLength={32}
        style={{ backgroundColor: AppColors.subtle, borderRadius: 12, padding: 14, fontSize: 17, color: AppColors.text }}
        editable={!busy} value={name} onChangeText={setName} />
      <BadgeButton disabled={busy} secondary onPress={pick}>{picture ? 'Profilbild ändern' : 'Profilbild auswählen'}</BadgeButton>
      {!!picture && <BadgeButton disabled={busy} secondary onPress={() => setPicture(undefined)}>Profilbild entfernen</BadgeButton>}
    </View>
    {earned.length > 0 && <View style={s.card}>
      <Text style={s.heading}>Abzeichen am Profilbild</Text>
      {earned.map(([, title, key]) => <BadgeButton key={key} secondary={frame !== key} onPress={() => setFrame(key)}>{title}</BadgeButton>)}
      <BadgeButton secondary={!!active} onPress={() => setFrame(undefined)}>Ohne Rahmen</BadgeButton>
    </View>}
    <Text style={s.text}>Profilbild und Wanderpass werden mit deinem Konto synchronisiert. Die Freigabe für Freunde kannst du im Hundeprofil ändern.</Text>
    {!!error && <Text accessibilityRole="alert" style={s.text}>{error}</Text>}
    <BadgeButton disabled={busy || !name.trim()} onPress={save}>{dog.name ? 'Profil speichern' : 'Profil anlegen'}</BadgeButton>
    {!!dog.name && <BadgeButton secondary disabled={busy} onPress={onDone}>Abbrechen</BadgeButton>}
    <ProfilePhotoEditor image={draft} onCancel={() => setDraft(null)} onApply={apply} />
  </ScrollView>;
}
