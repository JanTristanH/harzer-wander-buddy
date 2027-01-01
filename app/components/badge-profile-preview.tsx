import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import React from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { BadgeArtwork, badgeCrownSpace, ProfileAvatar } from './badge-artwork';
import { BadgeTitle } from './badge-title';
import { badgeTitle, type BadgeAlbum } from '@/lib/badge-types';
export function BadgeProfilePreview({
  album,
  name,
  count,
  picture,
  editable = false,
  offline = false,
  onName,
  onSlot,
  onAvatar,
  onFrame,
}: {
  album: BadgeAlbum;
  name: string;
  count: number;
  picture?: string;
  editable?: boolean;
  offline?: boolean;
  onName?: (name: string) => void;
  onSlot?: (slot: number) => void;
  onFrame?: () => void;
  onAvatar?: () => void;
}) {
  const colors = useTheme();
  const s = useS();
  const { width } = useWindowDimensions();
  const artSize = Math.min(96, Math.floor((width - 100) / 3) - 8);
  return (
    <View style={s.card}>
      <Pressable
        disabled={!editable || offline}
        onPress={onAvatar}
        accessibilityRole="button"
        accessibilityLabel="Profilbild ändern"
      >
        <ProfileAvatar
          showEmptyFrame
          image={picture}
          frame={
            album.entries.find((e) => e.id === album.selection.frame)?.frame
          }
          initials={name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((x) => x[0] || '')
            .join('')
            .toUpperCase()}
          size={126}
        />
        {editable ? (
          <View style={s.avatarAction}>
            <Feather name="edit-2" size={13} color={colors.ink('#596a4d')} />
            <Text style={s.avatarLabel}>
              Profilbild {picture ? 'ändern' : 'wählen'}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {editable && onFrame ? (
        <Pressable
          accessibilityRole="button"
          disabled={offline}
          onPress={onFrame}
          style={{ paddingHorizontal: 16, paddingVertical: 12, borderRadius: 22, backgroundColor: colors.buddy.tile }}
        >
          <Text style={{ color: colors.buddy.icon, fontWeight: '600' }}>
            {album.selection.frame ? 'Rahmen ändern' : 'Rahmen wählen'}
          </Text>
        </Pressable>
      ) : null}
      {editable ? (
        <View style={s.nameRow}>
          <TextInput placeholderTextColor={colors.buddy.placeholder}
            accessibilityLabel="Anzeigename"
            placeholder="Dein Name"
            editable={!offline}
            maxLength={50}
            value={name}
            onChangeText={onName}
            style={s.nameInput}
          />
          <Feather name="edit-2" size={16} color={colors.ink('#788777')} />
        </View>
      ) : (
        <Text style={s.name}>{name}</Text>
      )}
      <View style={{ alignItems: 'center' }}>
        <BadgeTitle title={badgeTitle(album)} />
      </View>
      <Text style={s.meta}>
        {count} Stempelstellen ·{' '}
        {album.entries.filter((e) => e.unlocked).length} Abzeichen
      </Text>
      <View style={s.slots}>
        {Array.from({ length: 3 }, (_, i) => {
          const entry = album.entries.find(
            (e) => e.id === album.selection.featured[i]
          );
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={
                entry
                  ? `${entry.name} bearbeiten`
                  : `Profilabzeichen ${i + 1} hinzufügen`
              }
              disabled={offline}
              onPress={() => onSlot?.(i)}
              style={s.slot}
            >
              <View
                style={[
                  s.circle,
                  entry
                    ? { width: artSize + 8, borderWidth: 0 }
                    // Same size and position as the medal of a filled slot, which reserves space for a crown.
                    : { width: artSize, height: artSize, marginTop: badgeCrownSpace(artSize), borderStyle: 'dashed' },
                ]}
              >
                {entry ? (
                  <BadgeArtwork entry={entry} size={artSize} />
                ) : (
                  <Feather name="plus" size={27} color={colors.ink('#7b8972')} />
                )}
                {entry && onSlot ? (
                  <View style={s.pencil}>
                    <Feather name="edit-2" size={11} color={colors.ink('#596a4d')} />
                  </View>
                ) : null}
              </View>
              <Text style={[s.slotLabel, entry && s.filledLabel]}>
                {entry?.name || 'Abzeichen hinzufügen'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {editable ? (
        <Text style={s.hint}>
          Name direkt bearbeiten. Tippe auf einen Kreis für deine Abzeichen.
        </Text>
      ) : null}
    </View>
  );
}
const useS = themedStyles((colors) => ({
  card: {
    padding: 22,
    borderRadius: 20,
    backgroundColor: colors.fill('#fff'),
    alignItems: 'center',
    gap: 12,
  },
  name: {
    fontFamily: Fonts.serif,
    fontWeight: '700',
    fontSize: 28,
    color: colors.ink('#20291f'),
    textAlign: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
  },
  nameInput: {
    fontFamily: Fonts.serif,
    fontWeight: '700',
    fontSize: 27,
    color: colors.ink('#20291f'),
    textAlign: 'center',
    minWidth: 0,
    flex: 1,
    padding: 5,
    borderBottomWidth: 1,
    borderBottomColor: colors.buddy.inputBorderStrong,
  },
  meta: { fontSize: 13, color: colors.app.textMuted, textAlign: 'center' },
  slots: { flexDirection: 'row', width: '100%', gap: 8, marginTop: 10 },
  slot: { flex: 1, minWidth: 0, alignItems: 'center', gap: 10 },
  circle: {
    width: 84,
    borderWidth: 1,
    borderColor: colors.line('#b7c3ac'),
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
  },
  avatarLabel: {
    fontSize: 12,
    color: colors.ink('#596a4d'),
  },
  pencil: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    backgroundColor: colors.fill('#fff'),
    borderWidth: 1,
    borderColor: colors.line('#c8d1bf'),
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotLabel: { fontSize: 11, color: colors.app.textMuted, textAlign: 'center' },
  filledLabel: { fontSize: 13, fontWeight: '600', color: colors.ink('#20291f') },
  hint: { fontSize: 12, color: colors.app.textMuted, textAlign: 'center', lineHeight: 18 },
}));
