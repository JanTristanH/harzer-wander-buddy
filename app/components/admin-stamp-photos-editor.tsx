import Feather from '@expo/vector-icons/Feather';
import React, { type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PageButton } from '@/components/page-shell';
import { StampImage } from '@/components/stamp-image';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { buildAuthenticatedImageSource } from '@/lib/images';
import {
  createStampPhotoDraft,
  MAX_STAMP_PHOTOS,
  moveStampPhotoDraft,
  type StampPhotoDraft,
} from '@/lib/stamp-photos';

type Props = {
  drafts: StampPhotoDraft[];
  onChange: (drafts: StampPhotoDraft[]) => void;
  accessToken?: string | null;
  disabled?: boolean;
  /** False when the backend stores only a title photo. */
  supportsGallery?: boolean;
};

/** Ordered list of own photos. The first entry is the title photo. */
export function AdminStampPhotosEditor({ drafts, onChange, accessToken, disabled = false, supportsGallery = true }: Props) {
  const colors = useTheme();
  const styles = useStyles();
  const update = (key: string, change: Partial<StampPhotoDraft>) =>
    onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Fotos</Text>
      <Text style={styles.hint}>
        {supportsGallery
          ? 'Das erste Foto ist das Titelbild. Die weiteren Fotos erscheinen beim Wischen in dieser Reihenfolge.'
          : 'Weitere Fotos sind gerade nicht verfügbar. Das Titelbild kannst du weiterhin bearbeiten.'}
      </Text>

      {drafts.length === 0 ? <Text style={styles.hint}>Noch keine Fotos hinterlegt.</Text> : null}

      {drafts.map((draft, index) => {
        const name = index === 0 ? 'Titelbild' : `Foto ${index + 1}`;
        const url = draft.url.trim();
        return (
          <View key={draft.key} style={[styles.photo, index === 0 && styles.titlePhoto]}>
            <View style={styles.photoHeader}>
              <View style={styles.preview}>
                {/^(https:\/\/|\/)\S+$/i.test(url) ? (
                  <StampImage
                    accessibilityLabel={`Vorschau ${name}`}
                    cachePolicy="disk"
                    contentFit="cover"
                    source={buildAuthenticatedImageSource(url, accessToken, { width: 256 })}
                    style={StyleSheet.absoluteFill}
                  />
                ) : <Feather color={colors.buddy.icon} name="image" size={20} />}
              </View>
              <Text style={styles.photoName}>{name}</Text>
              <IconAction disabled={disabled || index === 0} icon="arrow-up" label={`${name} nach vorne`}
                onPress={() => onChange(moveStampPhotoDraft(drafts, index, index - 1))} />
              <IconAction disabled={disabled || index === drafts.length - 1} icon="arrow-down" label={`${name} nach hinten`}
                onPress={() => onChange(moveStampPhotoDraft(drafts, index, index + 1))} />
              <IconAction danger disabled={disabled} icon="trash-2" label={`${name} entfernen`}
                onPress={() => onChange(drafts.filter(({ key }) => key !== draft.key))} />
            </View>

            <Text style={styles.label}>Bild-URL</Text>
            <TextInput
              accessibilityLabel={`Bild-URL ${name}`}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!disabled}
              keyboardType="url"
              onChangeText={(value) => update(draft.key, { url: value })}
              placeholder="https://..."
              placeholderTextColor={colors.buddy.placeholder}
              style={styles.input}
              value={draft.url}
            />
            <Text style={styles.label}>Bildtext (optional, Markdown)</Text>
            <TextInput
              accessibilityLabel={`Bildtext ${name}`}
              autoCapitalize="sentences"
              editable={!disabled}
              multiline
              onChangeText={(value) => update(draft.key, { caption: value })}
              placeholder="z. B. Motiv und Bildnachweis"
              placeholderTextColor={colors.buddy.placeholder}
              style={[styles.input, styles.caption]}
              textAlignVertical="top"
              value={draft.caption}
            />
            {index > 0 ? (
              <PageButton
                accessibilityLabel={`${name} als Titelbild festlegen`}
                disabled={disabled}
                icon="star"
                label="Als Titelbild festlegen"
                onPress={() => onChange(moveStampPhotoDraft(drafts, index, 0))}
                variant="secondary"
              />
            ) : null}
          </View>
        );
      })}

      {supportsGallery || drafts.length === 0 ? (
        <PageButton
          accessibilityLabel="Foto hinzufügen"
          disabled={disabled || drafts.length >= MAX_STAMP_PHOTOS}
          icon="plus"
          label={drafts.length >= MAX_STAMP_PHOTOS ? `Höchstens ${MAX_STAMP_PHOTOS} Fotos` : 'Foto hinzufügen'}
          onPress={() => onChange([...drafts, createStampPhotoDraft()])}
          variant="secondary"
        />
      ) : null}
    </View>
  );
}

function IconAction({ icon, label, onPress, disabled, danger = false }: {
  icon: ComponentProps<typeof Feather>['name'];
  label: string;
  onPress: () => void;
  disabled: boolean;
  danger?: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconAction, disabled && styles.disabled, pressed && styles.pressed]}>
      <Feather color={danger ? colors.buddy.error : colors.buddy.icon} name={icon} size={20} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  card: { borderRadius: 18, backgroundColor: colors.fill('#ffffff'), padding: 14, gap: 12 },
  title: { color: colors.buddy.titleText, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 20 },
  photo: { borderRadius: 16, borderWidth: 1, borderColor: colors.buddy.border, padding: 12, gap: 8 },
  titlePhoto: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.selected },
  photoHeader: { flexDirection: 'row', alignItems: 'center' },
  preview: {
    width: 64,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.buddy.illustration,
  },
  photoName: { flex: 1, marginLeft: 12, color: colors.buddy.titleText, fontSize: 15, fontWeight: '700' },
  iconAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
  pressed: { opacity: 0.7 },
  label: { color: colors.buddy.onSecondary, fontSize: 13, fontWeight: '600' },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#ffffff'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.buddy.titleText,
    fontSize: 14,
  },
  caption: { minHeight: 64 },
}));
