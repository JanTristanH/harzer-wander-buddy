import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useOpenTab } from '@/hooks/use-open-tab';
import React, { useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from '@/components/safe-area';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { AuthGuard } from '@/components/auth-guard';
import { BadgeArtwork } from '@/components/badge-artwork';
import { BadgeProfilePreview } from '@/components/badge-profile-preview';
import { useTheme } from '@/hooks/use-theme';
import { BadgeButton, BadgeLoadState, BadgePage, useBadgeStyles } from '@/components/badge-ui';
import { saveBadgeProfile, updateCurrentUserProfile, uploadProfileImage } from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { useBadgeAlbum } from '@/lib/badges';
import { triggerHaptic } from '@/lib/haptics-preferences';
import type { UploadableImage } from '@/lib/image-upload';
import { ProfilePhotoEditor } from '@/components/profile-photo-editor';
import { ProfileImageViewer } from '@/components/profile-image-viewer';
import type { BadgeSelection } from '@/lib/badge-types';
import { requireOnlineForWrite } from '@/lib/offline-write';
import { queryKeys, useAuthorizedRequest } from '@/lib/queries';

// The modal is its own full-screen window. Its own provider measures that window,
// because a parent provider (e.g. below the offline banner) can report a top
// inset of 0 for this screen while the modal still starts under the status bar.
function PickerBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <PickerBackdropContent>{children}</PickerBackdropContent>
    </SafeAreaProvider>
  );
}

function PickerBackdropContent({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="badge-picker-backdrop"
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 14,
        paddingTop: insets.top + 14,
        paddingBottom: insets.bottom + 14,
      }}
    >
      <DialogBackdrop />
      {children}
    </View>
  );
}

function Customize() {
  const s = useBadgeStyles();
  const colors = useTheme();
  const { data, error, refetch } = useBadgeAlbum();
  const { badge, picker: initialPicker, slot } = useLocalSearchParams<{
    badge?: string;
    picker?: string;
    slot?: string;
  }>();
  const {
    currentUserProfile,
    preloadCurrentUserProfile,
    sendPendingProfile,
    setCurrentUserProfile,
    canPerformWrites,
    isOffline,
  } = useAuth();
  const claims = useIdTokenClaims<{ sub?: string }>();
  const openTab = useOpenTab();
  const request = useAuthorizedRequest();
  const client = useQueryClient();
  const [selection, setSelection] = useState<BadgeSelection | null>(null);
  const [name, setName] = useState(currentUserProfile?.name || '');
  const sourceName = useRef(currentUserProfile?.name || '');
  const [photoDraft, setPhotoDraft] = useState<UploadableImage | null>(null);
  const [selectedImage, setSelectedImage] = useState<UploadableImage | null>(null);
  async function pickImage() {
    try {
      requireOnlineForWrite(canPerformWrites);
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: Platform.OS !== 'web',
        aspect: [1, 1],
        mediaTypes: ['images'],
        quality: 1,
      });
      if (result.canceled || !result.assets.length) return;
      const asset = result.assets[0];
      const applyImage = Platform.OS === 'web' ? setPhotoDraft : setSelectedImage;
      applyImage({
        uri: asset.uri,
        fileName: asset.fileName || `profile-${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
      });
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Bild konnte nicht ausgewählt werden.');
    }
  }
  const [frames, setFrames] = useState(initialPicker === 'frame' && !isOffline);
  const [picker, setPicker] = useState<number | null>(
    slot !== undefined ? Math.max(0, Math.min(2, Number(slot) || 0)) : null
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!currentUserProfile && preloadCurrentUserProfile) {
      void preloadCurrentUserProfile().catch((error) =>
        setMessage(error instanceof Error ? error.message : 'Profil konnte nicht geladen werden.')
      );
    }
  }, [currentUserProfile, preloadCurrentUserProfile]);
  const disabled = isOffline || !canPerformWrites || saving;
  useEffect(() => {
    const nextName = currentUserProfile?.name || '';
    setName((draft) => (draft === sourceName.current ? nextName : draft));
    sourceName.current = nextName;
  }, [currentUserProfile?.name]);
  useEffect(() => {
    if (!data || selection) return;
    const featured = [...data.selection.featured];
    if (
      badge &&
      data.entries.some((e) => e.id === badge && e.unlocked) &&
      !featured.includes(badge) &&
      featured.length < 3
    )
      featured.push(badge);
    setSelection({ ...data.selection, featured });
  }, [data, selection, badge]);
  const change = (value: Partial<BadgeSelection>) =>
    setSelection((old) => (old ? { ...old, ...value } : old));
  function closePicker() {
    setPicker(null);
    setFrames(false);
  }
  function choose(id: string) {
    if (!selection || picker === null || disabled) return;
    const next = Array.from({ length: 3 }, (_, i) => selection.featured[i] || '');
    const previous = next.indexOf(id);
    if (id && previous >= 0 && previous !== picker) next[previous] = next[picker];
    next[picker] = id;
    change({ featured: next });
    setPicker(null);
  }
  async function save() {
    if (!data || !selection || saving) return;
    if (!name.trim()) {
      setMessage('Bitte gib einen Namen ein.');
      return;
    }
    setSaving(true);
    setMessage('');
    let nameSaved = false;
    try {
      requireOnlineForWrite(canPerformWrites);
      if (selectedImage || name.trim() !== (currentUserProfile?.name || '').trim()) {
        if (!currentUserProfile)
          throw new Error('Profildaten fehlen. Bitte lade das Profil erneut.');
        // Changes from an offline onboarding are older and must not arrive after this save.
        await sendPendingProfile?.();
        const upload = selectedImage
          ? await request((token) => uploadProfileImage(token, selectedImage))
          : null;
        // Without a new image the picture stays untouched; the known one may be outdated.
        const updated = await request((token) =>
          updateCurrentUserProfile(token, { name: name.trim(), ...(upload ? { picture: upload.url } : {}) }, currentUserProfile.id)
        );
        setCurrentUserProfile({
          ...currentUserProfile,
          name: updated.name || name.trim(),
          picture: updated.picture || upload?.url || currentUserProfile.picture,
        }, !!upload);
        setSelectedImage(null);
        nameSaved = true;
        await client.invalidateQueries({
          queryKey: queryKeys.profileOverview(claims?.sub),
        });
      }
      const featured = [...new Set(selection.featured.filter(Boolean))].slice(0, 3);
      const result = await request((token) => saveBadgeProfile(token, { ...selection, featured }));
      await client.invalidateQueries({ queryKey: ['badgeAlbum'] });
      setSelection(result.selection);
      void triggerHaptic('success');
      disableLeaveGuard();
      openTab('/(tabs)/profile', { replace: true });
    } catch (nextError) {
      void triggerHaptic('error');
      const detail =
        nextError instanceof Error
          ? nextError.message
          : 'Die Auswahl konnte nicht gespeichert werden.';
      setMessage(
        (nameSaved
          ? 'Name und Profilbild gespeichert. Die Abzeichenauswahl wurde noch nicht gespeichert: '
          : '') + detail
      );
    } finally {
      setSaving(false);
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  const hasChanges =
    !!selectedImage ||
    name.trim() !== (currentUserProfile?.name || '').trim() ||
    !!(selection && data && JSON.stringify(selection) !== JSON.stringify(data.selection));
  const disableLeaveGuard = usePreventRemove(hasChanges || saving, ({ repeat }) => {
    if (saving) return;
    if (Platform.OS === 'web') {
      // Alert.alert renders nothing on react-native-web; fall back to the browser dialog.
      if (window.confirm('Du hast ungespeicherte Änderungen. Wirklich verwerfen?')) repeat();
      return;
    }
    Alert.alert('Änderungen speichern?', 'Du hast ungespeicherte Änderungen.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Verwerfen', style: 'destructive', onPress: repeat },
      { text: 'Speichern', onPress: () => void saveRef.current() },
    ]);
  });
  return (
    <BadgePage
      title="Profil bearbeiten"
      footer={
        data && selection ? (
          <>
            {message ? (
              <Text accessibilityRole="alert" style={[s.text, s.notice]}>
                {message}
              </Text>
            ) : null}
            <BadgeButton disabled={disabled} onPress={() => void save()}>
              {saving ? 'Wird gespeichert …' : 'Änderungen speichern'}
            </BadgeButton>
          </>
        ) : undefined
      }
    >
      <ProfilePhotoEditor image={photoDraft} onCancel={() => setPhotoDraft(null)} onApply={image => { setSelectedImage(image); setPhotoDraft(null); }} />
      {!data || !selection ? (
        <BadgeLoadState error={error} retry={() => void refetch()} />
      ) : (
        <>
          {data.selectionChanged ? (
            <Text style={[s.text, s.notice]}>
              Besuche geändert: Nicht mehr berechtigte Auswahlen wurden entfernt.
            </Text>
          ) : null}
          <BadgeProfilePreview
            album={{ ...data, selection }}
            name={name}
            picture={selectedImage?.uri || currentUserProfile?.picture}
            count={data.entries.find((e) => e.id === 'emperor')?.progress[0]?.current || 0}
            editable
            offline={disabled}
            onName={setName}
            onSlot={setPicker}
            onFrame={() => setFrames(true)}
            onAvatar={() => void pickImage()}
          />
          <ProfileImageViewer uri={selectedImage?.uri || currentUserProfile?.picture}>
            <Text style={s.text}>Profilbild groß ansehen</Text>
          </ProfileImageViewer>
          {selectedImage ? (
            <Text style={s.text}>Andere sehen dein neues Profilbild nach einer kurzen Prüfung.</Text>
          ) : null}
          <View style={s.card}>
            <Text style={s.heading}>Dein Titel</Text>
            <View style={s.row}>
              {[
                { id: '', label: 'Kein Titel' },
                { id: 'wanderer', label: 'Wanderer' },
                ...data.entries.filter((e) => e.unlocked).flatMap((e) => e.titles),
              ].map((title) => (
                <Pressable
                  key={title.id}
                  disabled={disabled}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selection.title === title.id }}
                  aria-checked={selection.title === title.id}
                  onPress={() => change({ title: title.id })}
                  accessibilityLabel={title.label}
                  style={[s.chip, { maxWidth: '100%', borderWidth: 2, borderColor: selection.title === title.id ? colors.buddy.accent : 'transparent' }, selection.title === title.id && { backgroundColor: colors.buddy.selected }]}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.text, selection.title === title.id && { color: colors.buddy.icon, fontWeight: '700' }]}>{selection.title === title.id ? '✓ ' : ''}{title.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Modal
            visible={frames || picker !== null}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={closePicker}
          >
            <PickerBackdrop>
              <ScrollView
                style={{
                  width: '100%',
                  maxWidth: 600,
                  maxHeight: '85%',
                  ...dialogSurface(colors, colors.fill('#f7f5ef')),
                  borderRadius: 22,
                }}
                contentContainerStyle={{ padding: 22, gap: 16 }}
              >
                <View style={[s.row, { justifyContent: 'space-between' }]}>
                  <Text style={s.heading}>{frames ? 'Rahmen wählen' : 'Abzeichen aussuchen'}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Auswahl schließen"
                    onPress={closePicker}
                    style={{ padding: 10 }}
                  >
                    <Feather color={colors.ink('#000000')} name="x" size={22} />
                  </Pressable>
                </View>
                {frames ? (
                  <Text style={s.text}>Mit jedem Abzeichen schaltest du seinen Rahmen frei.</Text>
                ) : null}
                {frames ? (
                  <View style={s.row}>
                    {[{ id: '', name: 'Kein Rahmen', frame: '', unlocked: true }, ...data.entries].map(
                      (e) => (
                        <Pressable
                          key={e.id}
                          disabled={disabled || !e.unlocked}
                          accessibilityRole="radio"
                          accessibilityLabel={`Rahmen ${e.name}`}
                          accessibilityState={{
                            checked: selection.frame === e.id,
                            disabled: disabled || !e.unlocked,
                          }}
                          onPress={() => {
                            change({ frame: e.id });
                            closePicker();
                          }}
                          style={{
                            width: 90,
                            padding: 7,
                            borderWidth: selection.frame === e.id ? 2 : 1,
                            borderColor: selection.frame === e.id ? colors.buddy.accent : colors.buddy.border,
                            borderRadius: 14,
                            alignItems: 'center',
                            gap: 6,
                            opacity: e.unlocked ? 1 : 0.4,
                          }}
                        >
                          <BadgeArtwork frame={e.frame} locked={!e.unlocked} size={66} />
                          <Text style={{ color: colors.ink('#000000'), fontSize: 11, textAlign: 'center' }}>{e.name}</Text>
                        </Pressable>
                      )
                    )}
                  </View>
                ) : (
                  <>
                    <Text style={s.text}>Platz {(picker || 0) + 1}</Text>
                    <View style={s.row}>
                      {data.entries.map((entry) => {
                        const from = selection.featured.indexOf(entry.id);
                        const swap =
                          picker !== null &&
                          !!selection.featured[picker] &&
                          from >= 0 &&
                          from !== picker &&
                          entry.unlocked;
                        const action = swap ? `Mit Platz ${from + 1} tauschen` : 'Auswählen';
                        return (
                          <Pressable
                            key={entry.id}
                            accessibilityRole="radio"
                            accessibilityLabel={swap ? `${entry.name}, ${action}` : entry.name}
                            accessibilityState={{
                              checked: picker !== null && selection.featured[picker] === entry.id,
                              disabled: disabled || !entry.unlocked,
                            }}
                            disabled={disabled || !entry.unlocked}
                            onPress={() => choose(entry.id)}
                            style={{
                              width: '46%',
                              flexGrow: 1,
                              alignItems: 'center',
                              padding: 12,
                              gap: 8,
                              backgroundColor: colors.buddy.tile,
                              borderRadius: 20,
                              borderWidth:
                                picker !== null && selection.featured[picker] === entry.id ? 2 : 1,
                              borderColor: colors.buddy.accent,
                              opacity: entry.unlocked ? 1 : 0.4,
                            }}
                          >
                            <BadgeArtwork entry={entry} locked={!entry.unlocked} size={88} />
                            <Text style={[s.text, { fontSize: 13, textAlign: 'center' }]}>
                              {entry.name}
                            </Text>
                            <Text style={{ fontSize: 14, fontWeight: '700', color: entry.unlocked ? colors.buddy.icon : colors.app.textMuted, backgroundColor: entry.unlocked ? colors.fill('#e6eee4') : colors.fill('#eceae2'), paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, overflow: 'hidden' }}>
                              {picker !== null && selection.featured[picker] === entry.id
                                ? '✓ Auf diesem Platz'
                                : entry.unlocked
                                  ? action
                                  : 'Noch offen'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <BadgeButton secondary disabled={disabled} onPress={() => choose('')}>
                      Diesen Platz leeren
                    </BadgeButton>
                  </>
                )}
              </ScrollView>
            </PickerBackdrop>
          </Modal>
        </>
      )}
    </BadgePage>
  );
}
export default function CustomizeBadgesScreen() {
  return (
    <AuthGuard>
      <Customize />
    </AuthGuard>
  );
}
