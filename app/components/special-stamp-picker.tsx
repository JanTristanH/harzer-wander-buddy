import React, { useCallback, useState } from 'react';
import { FlatList, Text, TextInput, View } from 'react-native';

import { CheckRow } from '@/components/check-row';
import { ScanListPage } from '@/components/scan-list-page';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { Stampbox } from '@/lib/api';

/** List to choose the special stamps of a booklet by hand, without those already collected. */
export function SpecialStampPicker({ stamps, selected, expected, onSave, onCancel }: {
  stamps: Stampbox[]; selected: string[];
  /** Number of stamps found in the photos without a place, 0 if unknown. */
  expected: number;
  onSave: (ids: string[]) => void; onCancel: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set(selected));
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const toggle = useCallback((id: string) => setIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  return (
    <ScanListPage action={ids.size ? `${ids.size} Sonderstempel übernehmen` : 'Ohne Sonderstempel weiter'} closeLabel="Abbrechen"
      onAction={() => onSave([...ids])} onClose={onCancel} title="Sonderstempel">
      <View style={styles.intro}>
        <Text style={styles.text}>{expected > 0 ? `In den Fotos ${expected === 1 ? 'ist 1 Stempel' : `sind ${expected} Stempel`} ohne Zuordnung. ` : ''}Schon gesammelte stehen nicht in der Liste.</Text>
        <TextInput accessibilityLabel="Sonderstempel suchen" autoCorrect={false} onChangeText={setSearch} placeholder="Name suchen"
          placeholderTextColor={colors.app.textMuted} style={styles.search} value={search} />
      </View>
      <FlatList
        ListEmptyComponent={<Text style={styles.text}>Kein Sonderstempel gefunden.</Text>}
        contentContainerStyle={styles.content}
        data={term ? stamps.filter((stamp) => `${stamp.number} ${stamp.name}`.toLowerCase().includes(term)) : stamps}
        extraData={ids}
        keyExtractor={(stamp) => stamp.ID}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <CheckRow checked={ids.has(item.ID)} id={item.ID} label={item.name} onPress={toggle} />}
        style={styles.fill}
      />
    </ScanListPage>
  );
}

const column = { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 20 } as const;
const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  intro: { ...column, gap: 12, paddingTop: 4, paddingBottom: 12 },
  content: { ...column, gap: 8, paddingBottom: 16 },
  text: { color: colors.buddy.body, fontSize: 15, lineHeight: 22 },
  search: {
    minHeight: 52, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong, borderRadius: 16,
    backgroundColor: colors.buddy.input, color: colors.buddy.titleText, fontSize: 17,
  },
}));
