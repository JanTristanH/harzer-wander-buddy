import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { DayDialog } from '@/components/booklet-number-grid';
import { CheckRow } from '@/components/check-row';
import { ScanListPage } from '@/components/scan-list-page';
import { Layout } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';
import type { Stampbox } from '@/lib/api';
import { formatVisitDay } from '@/lib/redate-visits';

export type DateGroup = { title: string; stamps: Stampbox[] };

/** Changes the day of several new stamps before they are saved, one selection after the other. */
export function ScanDatesDialog({ groups, days, suggested, onChange, onClose }: {
  groups: DateGroup[];
  /** Days other than today, by stamp. */
  days: ReadonlyMap<string, Date>;
  /** Stamps whose day was read in the photo. */
  suggested: ReadonlySet<string>;
  onChange: (ids: string[], day: Date | null) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [choosing, setChoosing] = useState(false);
  const all = useMemo(() => groups.flatMap((group) => group.stamps.map((stamp) => stamp.ID)), [groups]);
  const rows = groups.flatMap((group) => [{ group, stamp: undefined }, ...group.stamps.map((stamp) => ({ group, stamp }))]);
  const complete = selected.size === all.length;

  const toggle = useCallback((id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  function toggleGroup(title: string) {
    const ids = groups.find((group) => group.title === title)?.stamps.map((stamp) => stamp.ID) ?? [];
    setSelected((current) => {
      const rest = [...current].filter((id) => !ids.includes(id));
      return new Set(ids.every((id) => current.has(id)) ? rest : [...rest, ...ids]);
    });
  }

  // Starts at the day of the selection if it has one.
  const [first] = selected;
  const firstDay = days.get(first) ?? null;
  const shared = [...selected].every((id) => days.get(id)?.toDateString() === firstDay?.toDateString()) ? firstDay : null;
  return (
    <ScanListPage action={selected.size ? `Datum für ${selected.size} Stempel ändern` : 'Stempel auswählen'} closeLabel="Fertig" disabled={!selected.size}
      onAction={() => setChoosing(true)} onClose={onClose} title="Datum ändern">
      <FlatList
        ListHeaderComponent={<View style={styles.intro}>
          <Text style={styles.text}>Wähle Stempel vom selben Tag aus und ändere ihr Datum gemeinsam. Danach kannst du die nächsten wählen.</Text>
          <Pressable accessibilityRole="button" onPress={() => setSelected(new Set(complete ? [] : all))} style={styles.all}>
            <Text style={styles.link}>{complete ? 'Auswahl aufheben' : 'Alle auswählen'}</Text>
          </Pressable>
        </View>}
        contentContainerStyle={styles.content}
        data={rows}
        extraData={selected}
        keyExtractor={({ group, stamp }) => stamp?.ID ?? group.title}
        renderItem={({ item: { group, stamp } }) => stamp
          ? <CheckRow checked={selected.has(stamp.ID)} detail={days.has(stamp.ID) ? `${formatVisitDay(days.get(stamp.ID)!)}${suggested.has(stamp.ID) ? ' · erkannt' : ''}` : 'Heute'} id={stamp.ID}
            label={group.title === 'Sonderstempel' ? stamp.name : `${stamp.number} · ${stamp.name}`} onPress={toggle} />
          : <CheckRow checked={group.stamps.every(({ ID }) => selected.has(ID))} heading id={group.title} label={group.title} onPress={toggleGroup} />}
        style={styles.fill}
      />
      {choosing ? <DayDialog body={selected.size === 1 ? 'Gilt für den ausgewählten Stempel.' : `Gilt für die ${selected.size} ausgewählten Stempel.`}
        day={shared} onCancel={() => setChoosing(false)} title="Datum ändern"
        onSave={(day) => { onChange([...selected], day); setSelected(new Set()); setChoosing(false); }} /> : null}
    </ScanListPage>
  );
}

const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 16 },
  intro: { gap: 4, paddingTop: 4 },
  text: { color: colors.buddy.body, fontSize: 15, lineHeight: 22 },
  all: { minHeight: Layout.touchTarget, alignSelf: 'flex-start', justifyContent: 'center' },
  link: { color: colors.buddy.link, fontSize: 15, fontWeight: '700' },
}));
